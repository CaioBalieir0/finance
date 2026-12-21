package main

import (
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"sync"
	"time"
)

const (
	web = iota
	api
)

type upstreams [2]*httputil.ReverseProxy

type wakeAttempt struct {
	done   chan struct{}
	routes *upstreams
}

type gateway struct {
	idle  time.Duration
	start func() ([2]*url.URL, error)
	stop  func() error

	mu         sync.Mutex
	active     int
	timer      *time.Timer
	generation uint64
	routes     *upstreams
	waking     *wakeAttempt
	stopping   chan struct{}
	needsStop  bool
}

func newGateway(idle time.Duration, start func() ([2]*url.URL, error), stop func() error) *gateway {
	return &gateway{idle: idle, start: start, stop: stop}
}

func (g *gateway) handler(service int) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/health" {
			g.mu.Lock()
			routes := g.routes
			g.mu.Unlock()
			if routes == nil {
				unavailable(w)
				return
			}
			routes[service].ServeHTTP(w, r)
			return
		}

		g.mu.Lock()
		g.active++
		g.cancelIdle()
		g.mu.Unlock()
		defer func() {
			g.mu.Lock()
			g.active--
			g.scheduleIdle()
			g.mu.Unlock()
		}()

		if routes := g.awaitUpstreams(r); routes != nil {
			routes[service].ServeHTTP(w, r)
		} else if r.Context().Err() == nil {
			unavailable(w)
		}
	})
}

func (g *gateway) awaitUpstreams(r *http.Request) *upstreams {
	for r.Context().Err() == nil {
		g.mu.Lock()
		if stopping := g.stopping; stopping != nil {
			g.mu.Unlock()
			select {
			case <-stopping:
				continue
			case <-r.Context().Done():
				return nil
			}
		}
		if routes := g.routes; routes != nil {
			g.mu.Unlock()
			return routes
		}
		if g.waking == nil {
			g.waking = &wakeAttempt{done: make(chan struct{})}
			g.needsStop = true
			go g.wake(g.waking)
		}
		attempt := g.waking
		g.mu.Unlock()
		select {
		case <-attempt.done:
			return attempt.routes
		case <-r.Context().Done():
			return nil
		}
	}
	return nil
}

func (g *gateway) wake(attempt *wakeAttempt) {
	targets, err := g.start()
	if err != nil {
		log.Printf("wake Web and API: %v", err)
	} else {
		routes := new(upstreams)
		for service, target := range targets {
			routes[service] = &httputil.ReverseProxy{
				Rewrite: func(request *httputil.ProxyRequest) {
					request.SetURL(target)
					request.Out.Host = request.In.Host
					request.SetXForwarded()
				},
				ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
					if r.Context().Err() == nil {
						log.Printf("proxy to %s: %v", target.Host, err)
						g.mu.Lock()
						if g.routes == routes {
							g.routes = nil
						}
						g.mu.Unlock()
					}
					unavailable(w)
				},
			}
		}
		attempt.routes = routes
	}

	g.mu.Lock()
	g.routes = attempt.routes
	g.waking = nil
	close(attempt.done)
	g.scheduleIdle()
	g.mu.Unlock()
}

// The caller holds g.mu when changing the idle timer or lifecycle state.
func (g *gateway) cancelIdle() {
	g.generation++
	if g.timer != nil {
		g.timer.Stop()
		g.timer = nil
	}
}

func (g *gateway) scheduleIdle() {
	if g.active != 0 || g.waking != nil || g.stopping != nil || !g.needsStop || g.timer != nil {
		return
	}
	generation := g.generation
	g.timer = time.AfterFunc(g.idle, func() { g.stopIdle(generation) })
}

func (g *gateway) stopIdle(generation uint64) {
	g.mu.Lock()
	if generation != g.generation {
		g.mu.Unlock()
		return
	}
	g.timer = nil
	g.routes = nil
	g.stopping = make(chan struct{})
	g.mu.Unlock()

	err := g.stop()
	if err != nil {
		log.Printf("stop idle Web and API: %v", err)
	}

	g.mu.Lock()
	g.needsStop = err != nil
	close(g.stopping)
	g.stopping = nil
	g.scheduleIdle()
	g.mu.Unlock()
}

func unavailable(w http.ResponseWriter) {
	w.Header().Set("Retry-After", "5")
	http.Error(w, "Finance is temporarily unavailable", http.StatusServiceUnavailable)
}

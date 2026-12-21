package main

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync/atomic"
	"testing"
	"time"
)

func waitFor[T any](t *testing.T, result <-chan T) T {
	t.Helper()
	select {
	case value := <-result:
		return value
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for gateway")
		var zero T
		return zero
	}
}

func request(handler http.Handler, path string) <-chan *httptest.ResponseRecorder {
	result := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
		result <- response
	}()
	return result
}

func backend(t *testing.T, handler http.HandlerFunc) *url.URL {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	address, err := url.Parse(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	return address
}

func TestWebAndAPIShareOneWake(t *testing.T) {
	web := backend(t, func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, r.URL.RequestURI())
	})
	api := backend(t, func(w http.ResponseWriter, _ *http.Request) { fmt.Fprint(w, "api") })
	started := make(chan struct{}, 2)
	ready := make(chan struct{})
	var starts atomic.Int32
	gateway := newGateway(time.Hour, func() ([2]*url.URL, error) {
		starts.Add(1)
		started <- struct{}{}
		<-ready
		return [2]*url.URL{web, api}, nil
	}, func() error { return nil })

	webResponse := request(gateway.handler(0), "/settings?tab=one")
	waitFor(t, started)
	apiResponse := request(gateway.handler(1), "/api/accounts")
	close(ready)
	if got := waitFor(t, webResponse).Body.String(); got != "/settings?tab=one" {
		t.Fatalf("Web response = %q", got)
	}
	if got := waitFor(t, apiResponse).Body.String(); got != "api" {
		t.Fatalf("API response = %q", got)
	}
	if got := starts.Load(); got != 1 {
		t.Fatalf("startup count = %d", got)
	}
}

func TestIdleShutdownWaitsForActiveRequestAndNewWakeWaitsForShutdown(t *testing.T) {
	const idle = 50 * time.Millisecond
	entered := make(chan struct{}, 2)
	release := make(chan struct{})
	web := backend(t, func(w http.ResponseWriter, _ *http.Request) {
		entered <- struct{}{}
		<-release
		w.WriteHeader(http.StatusNoContent)
	})
	started := make(chan struct{}, 2)
	stopped := make(chan struct{})
	stopEntered := make(chan struct{}, 2)
	gateway := newGateway(idle, func() ([2]*url.URL, error) {
		started <- struct{}{}
		return [2]*url.URL{web, web}, nil
	}, func() error {
		stopEntered <- struct{}{}
		<-stopped
		return nil
	})

	first := request(gateway.handler(0), "/")
	waitFor(t, started)
	waitFor(t, entered)
	select {
	case <-stopEntered:
		t.Error("shutdown began while the request was in progress")
	case <-time.After(2 * idle):
	}
	close(release)
	if got := waitFor(t, first).Code; got != http.StatusNoContent {
		t.Fatalf("status = %d", got)
	}
	waitFor(t, stopEntered)

	second := request(gateway.handler(1), "/api/accounts")
	select {
	case <-started:
		t.Error("startup began before shutdown finished")
	case <-time.After(idle):
	}
	close(stopped)
	waitFor(t, started)
	if got := waitFor(t, second).Code; got != http.StatusNoContent {
		t.Fatalf("status after wake = %d", got)
	}
}

func TestHealthDoesNotWakeGatewayAndFailedWakeCanRetry(t *testing.T) {
	api := backend(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	var starts atomic.Int32
	gateway := newGateway(time.Hour, func() ([2]*url.URL, error) {
		if starts.Add(1) == 1 {
			return [2]*url.URL{}, errors.New("unavailable")
		}
		return [2]*url.URL{api, api}, nil
	}, func() error { return nil })

	if got := waitFor(t, request(gateway.handler(1), "/api/health")).Code; got != http.StatusServiceUnavailable {
		t.Fatalf("sleeping health status = %d", got)
	}
	if got := starts.Load(); got != 0 {
		t.Fatalf("health unexpectedly started the stack: %d", got)
	}
	if got := waitFor(t, request(gateway.handler(1), "/api/accounts")).Code; got != http.StatusServiceUnavailable {
		t.Fatalf("failed wake status = %d", got)
	}
	if got := waitFor(t, request(gateway.handler(1), "/api/accounts")).Code; got != http.StatusOK {
		t.Fatalf("retry status = %d", got)
	}
}

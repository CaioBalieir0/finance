package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

const composeFile = "docker-compose.deploy.yml"

var serviceNames = [2]string{"web", "api"}

func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	if err := run(ctx); err != nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context) error {
	address, ports, err := listenerConfig(ctx)
	if err != nil {
		return err
	}

	g := newGateway(30*time.Minute, func() ([2]*url.URL, error) {
		return startServices(ports)
	}, func() error {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		_, err := compose(ctx, true, "stop", "--timeout", "15", "web", "api")
		return err
	})

	var listeners [2]net.Listener
	for service, port := range ports {
		listener, err := net.Listen("tcp", net.JoinHostPort(address, port))
		if err != nil {
			return fmt.Errorf("listen for %s: %w", serviceNames[service], err)
		}
		defer listener.Close()
		listeners[service] = listener
	}

	// After a proxy restart, running containers may have been left by the previous process.
	g.mu.Lock()
	g.needsStop = true
	g.scheduleIdle()
	g.mu.Unlock()

	var servers [2]*http.Server
	serverErrors := make(chan error, len(servers))
	for service, listener := range listeners {
		server := &http.Server{
			Handler:           g.handler(service),
			ReadHeaderTimeout: 10 * time.Second,
			IdleTimeout:       60 * time.Second,
		}
		servers[service] = server
		go func() { serverErrors <- server.Serve(listener) }()
		log.Printf("%s listener: %s", serviceNames[service], listener.Addr())
	}
	if socket := os.Getenv("NOTIFY_SOCKET"); socket != "" {
		conn, err := net.DialUnix("unixgram", nil, &net.UnixAddr{Name: socket, Net: "unixgram"})
		if err != nil {
			return fmt.Errorf("connect to systemd notification socket: %w", err)
		}
		_, err = conn.Write([]byte("READY=1"))
		conn.Close()
		if err != nil {
			return fmt.Errorf("notify systemd readiness: %w", err)
		}
	}

	select {
	case <-ctx.Done():
	case err := <-serverErrors:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	}

	shutdown, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	var done sync.WaitGroup
	for _, server := range servers {
		done.Go(func() {
			if err := server.Shutdown(shutdown); err != nil {
				log.Printf("shutdown HTTP listener: %v", err)
			}
		})
	}
	done.Wait()
	return nil
}

func listenerConfig(ctx context.Context) (string, [2]string, error) {
	var config struct {
		Services map[string]struct {
			Environment map[string]string
		}
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	args := []string{"compose", "--env-file", ".env", "-f", composeFile, "config", "--format", "json"}
	output, err := exec.CommandContext(ctx, "docker", args...).Output()
	if err != nil {
		return "", [2]string{}, fmt.Errorf("read Compose configuration: %w", err)
	}
	if err := json.Unmarshal(output, &config); err != nil {
		return "", [2]string{}, errors.New("invalid Compose configuration JSON")
	}
	env := config.Services["api"].Environment
	ip := env["APP_IP"]
	ports := [2]string{env["WEB_PORT"], env["API_PORT"]}
	if net.ParseIP(ip) == nil {
		return "", ports, errors.New("APP_IP must be an IP address")
	}
	for _, port := range ports {
		value, err := strconv.Atoi(port)
		if err != nil || value < 1 || value > 65535 {
			return "", ports, errors.New("WEB_PORT and API_PORT must be valid TCP ports")
		}
	}
	if ports[web] == ports[api] {
		return "", ports, errors.New("WEB_PORT and API_PORT must be different")
	}
	return ip, ports, nil
}

func startServices(ports [2]string) ([2]*url.URL, error) {
	var targets [2]*url.URL
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()
	if _, err := compose(ctx, true, "up", "-d", "--wait", "--wait-timeout", "180", "api", "web"); err != nil {
		return targets, err
	}
	for service, name := range serviceNames {
		output, err := compose(ctx, false, "port", name, ports[service])
		if err != nil {
			return targets, err
		}
		address := strings.TrimSpace(string(output))
		host, _, err := net.SplitHostPort(address)
		if err != nil || host != "127.0.0.1" {
			return targets, fmt.Errorf("expected a loopback port for %s", name)
		}
		targets[service] = &url.URL{Scheme: "http", Host: address}
	}
	return targets, nil
}

func compose(ctx context.Context, locked bool, command ...string) ([]byte, error) {
	args := append([]string{"compose", "--env-file", ".env", "-f", composeFile}, command...)
	program := "docker"
	if locked {
		args = append([]string{"-F", "-w", "45", ".wake-compose.lock", program}, args...)
		program = "flock"
	}
	cmd := exec.CommandContext(ctx, program, args...)
	output, err := cmd.Output()
	if err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			return nil, fmt.Errorf("compose %s: %w: %s", command[0], err, strings.TrimSpace(string(exit.Stderr)))
		}
		return nil, fmt.Errorf("compose %s: %w", command[0], err)
	}
	return output, nil
}

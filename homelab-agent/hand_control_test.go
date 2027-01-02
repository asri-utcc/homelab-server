package main

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type fakeInput struct {
	log []string
}

func newTestHand() (*handController, *fakeInput) {
	f := &fakeInput{}
	h := newHandController()
	h.move = func(x, y float64, p bool) error { f.log = append(f.log, "move"); return nil }
	h.button = func(b string, down bool) error {
		if down {
			f.log = append(f.log, "down:"+b)
		} else {
			f.log = append(f.log, "up:"+b)
		}
		return nil
	}
	h.wheel = func(dy, dx int) error { f.log = append(f.log, "wheel"); return nil }
	h.keys = func(vks []uint16) error { f.log = append(f.log, "keys"); return nil }
	h.osk = func() error { f.log = append(f.log, "osk"); return nil }
	h.sleep = func(time.Duration) {}
	return h, f
}

func TestHandInputIgnoredWhileDisarmed(t *testing.T) {
	h, f := newTestHand()
	resp := h.HandleInput([]handEvent{{T: "move", X: 0.5, Y: 0.5}, {T: "down", B: "left"}}, nil)
	if len(f.log) != 0 || resp["armed"] != false {
		t.Fatalf("disarmed input must be dropped, got %v %v", f.log, resp)
	}
}

func TestHandInputAppliedInOrderAndNoOrphanUp(t *testing.T) {
	h, f := newTestHand()
	h.SetArmed(true)
	h.HandleInput([]handEvent{{T: "up", B: "left"}, {T: "move", X: 0.1, Y: 0.2}, {T: "down", B: "left"}, {T: "up", B: "left"}, {T: "wheel", DY: 120}, {T: "action", Name: "back"}}, nil)
	got := strings.Join(f.log, ",")
	if got != "move,down:left,up:left,wheel,keys" {
		t.Fatalf("unexpected order: %s", got)
	}
}

func TestHandRejectsUnknownActionAndButton(t *testing.T) {
	h, f := newTestHand()
	h.SetArmed(true)
	resp := h.HandleInput([]handEvent{{T: "action", Name: "format_c"}, {T: "down", B: "x1"}}, nil)
	if resp["ok"] != false || len(f.log) != 0 {
		t.Fatalf("expected rejection, got %v %v", resp, f.log)
	}
}

func TestHandWatchdogReleasesStuckButton(t *testing.T) {
	h, f := newTestHand()
	now := time.Now()
	h.now = func() time.Time { return now }
	h.SetArmed(true)
	h.HandleInput([]handEvent{{T: "down", B: "left"}}, nil)
	now = now.Add(2 * time.Second)
	h.watchdogTick()
	if strings.Join(f.log, ",") != "down:left,up:left" {
		t.Fatalf("watchdog did not release: %v", f.log)
	}
}

func TestHandDisarmReleasesButtons(t *testing.T) {
	h, f := newTestHand()
	h.SetArmed(true)
	h.HandleInput([]handEvent{{T: "down", B: "right"}}, nil)
	h.SetArmed(false)
	if strings.Join(f.log, ",") != "down:right,up:right" {
		t.Fatalf("disarm did not release: %v", f.log)
	}
}

func TestHandStopTellsPageToClose(t *testing.T) {
	h, _ := newTestHand()
	h.SetArmed(true)
	h.mu.Lock()
	h.stopRequested = true
	h.mu.Unlock()
	resp := h.HandleInput(nil, nil)
	if resp["stop"] != true {
		t.Fatalf("expected stop flag, got %v", resp)
	}
}

func TestHandHTTPGuards(t *testing.T) {
	mux := http.NewServeMux()
	registerHandRoutes(mux)

	post := func(host, origin, token string) int {
		req := httptest.NewRequest(http.MethodPost, "http://"+host+"/api/hand/input", bytes.NewBufferString(`{"events":[]}`))
		req.Host = host
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		if token != "" {
			req.Header.Set("X-Hand-Token", token)
		}
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)
		return rr.Code
	}
	tok := handCtl.Token()
	if c := post("127.0.0.1:18470", "http://127.0.0.1:18470", tok); c != http.StatusOK {
		t.Fatalf("valid request rejected: %d", c)
	}
	if c := post("127.0.0.1:18470", "", "wrong"); c != http.StatusForbidden {
		t.Fatalf("bad token accepted: %d", c)
	}
	if c := post("evil.example:18470", "http://evil.example:18470", tok); c != http.StatusForbidden {
		t.Fatalf("rebinding host accepted: %d", c)
	}
	if c := post("127.0.0.1:18470", "https://evil.example", tok); c != http.StatusForbidden {
		t.Fatalf("foreign origin accepted: %d", c)
	}

	req := httptest.NewRequest(http.MethodGet, "http://evil.example/hand", nil)
	req.Host = "evil.example"
	rr := httptest.NewRecorder()
	mux.ServeHTTP(rr, req)
	if rr.Code != http.StatusForbidden || strings.Contains(rr.Body.String(), tok) {
		t.Fatalf("page with token served to foreign host")
	}
	req = httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18470/hand", nil)
	req.Host = "127.0.0.1:18470"
	rr = httptest.NewRecorder()
	mux.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), tok) || strings.Contains(rr.Body.String(), "__HAND_TOKEN__") {
		t.Fatalf("local page missing token")
	}
}

func TestHandDoubleClickCompletesAgainstOSTime(t *testing.T) {
	h, f := newTestHand()
	now := time.Now()
	h.now = func() time.Time { return now }
	h.dblMax = func() time.Duration { return 500 * time.Millisecond }
	h.SetArmed(true)
	// first click, second tap 300 ms later: one more click completes the OS double click
	h.HandleInput([]handEvent{{T: "down", B: "left"}, {T: "up", B: "left"}}, nil)
	now = now.Add(300 * time.Millisecond)
	h.HandleInput([]handEvent{{T: "dbl"}}, nil)
	if got := strings.Join(f.log, ","); got != "down:left,up:left,down:left,up:left" {
		t.Fatalf("recent first click: %v", got)
	}
	// a slow second tap (the first click is outside the OS time) gets a full pair
	f.log = nil
	h.HandleInput([]handEvent{{T: "down", B: "left"}, {T: "up", B: "left"}}, nil)
	now = now.Add(650 * time.Millisecond)
	h.HandleInput([]handEvent{{T: "dbl"}}, nil)
	if got := strings.Join(f.log, ","); got != "down:left,up:left,down:left,up:left,down:left,up:left" {
		t.Fatalf("slow second tap: %v", got)
	}
	// 'dbl' with nothing before it (e.g. a gesture mapped to double click) = a full pair
	f.log = nil
	now = now.Add(100 * time.Millisecond)
	h.HandleInput([]handEvent{{T: "dbl"}}, nil)
	if got := strings.Join(f.log, ","); got != "down:left,up:left,down:left,up:left" {
		t.Fatalf("bare dbl: %v", got)
	}
}

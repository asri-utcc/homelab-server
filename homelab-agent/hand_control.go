package main

import (
	"bytes"
	"crypto/rand"
	"crypto/subtle"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Hand Control: the gesture page (hand_control.html + hand_engine.js) runs MediaPipe in a local
// Edge/Chrome app window on this PC and turns hand poses into mouse/keyboard events; this file
// receives those events on the loopback UI server and injects them with the platform input layer.
// Nothing leaves the machine: camera frames stay in the browser, events stay on 127.0.0.1.

//go:embed hand_control.html
var handControlHTML []byte

//go:embed hand_engine.js
var handEngineJS []byte

const (
	handWindowTitle    = "Homelab Hand Control"
	handWindowW        = 380
	handWindowH        = 340
	handPageAliveAfter = 6 * time.Second
	handButtonWatchdog = 1500 * time.Millisecond
	maxHandSettingsLen = 64 * 1024
	maxHandEventsBatch = 64
)

type handRect struct {
	X, Y, W, H int
}

func clamp01(v float64) float64 {
	if math.IsNaN(v) || v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return v
}

type handEvent struct {
	T    string  `json:"t"`
	X    float64 `json:"x,omitempty"`
	Y    float64 `json:"y,omitempty"`
	B    string  `json:"b,omitempty"`
	DY   int     `json:"dy,omitempty"`
	DX   int     `json:"dx,omitempty"`
	Name string  `json:"name,omitempty"`
}

type handPageMeta struct {
	FPS     float64 `json:"fps"`
	Hands   int     `json:"hands"`
	Gesture string  `json:"gesture"`
	Mode    string  `json:"mode"`
}

// Named actions only: the page can trigger these chords but never arbitrary keystrokes.
var handActionKeys = map[string][]uint16{
	"back":          {0xA6},
	"forward":       {0xA7},
	"taskview":      {0x5B, 0x09},
	"desktop":       {0x5B, 'D'},
	"alttab":        {0x12, 0x09},
	"alttab_prev":   {0x12, 0x10, 0x09},
	"next_tab":      {0x11, 0x09},
	"prev_tab":      {0x11, 0x10, 0x09},
	"close_tab":     {0x11, 'W'},
	"playpause":     {0xB3},
	"next_track":    {0xB0},
	"prev_track":    {0xB1},
	"vol_up":        {0xAF},
	"vol_down":      {0xAE},
	"mute":          {0xAD},
	"zoom_in":       {0x11, 0xBB},
	"zoom_out":      {0x11, 0xBD},
	"zoom_reset":    {0x11, '0'},
	"dictation":     {0x5B, 'H'},
	"screenshot":    {0x5B, 0x10, 'S'},
	"escape":        {0x1B},
	"enter":         {0x0D},
	"copy":          {0x11, 'C'},
	"paste":         {0x11, 'V'},
	"undo":          {0x11, 'Z'},
	"minimize":      {0x5B, 0x28},
	"maximize":      {0x5B, 0x26},
	"start_menu":    {0x5B},
	"desktop_left":  {0x11, 0x5B, 0x25},
	"desktop_right": {0x11, 0x5B, 0x27},
	"page_up":       {0x21},
	"page_down":     {0x22},
}

type handController struct {
	mu            sync.Mutex
	token         string
	armed         bool
	stopRequested bool
	lastPageSeen  time.Time
	lastInput     time.Time
	launchedAt    time.Time
	buttonsDown   map[string]bool
	cmd           *exec.Cmd
	primaryOnly   bool
	meta          handPageMeta
	eventsTotal   int64
	actionsTotal  int64
	lastAction    string
	lastError     string
	watchdogOnce  sync.Once

	// injectable for tests
	move   func(x, y float64, primaryOnly bool) error
	button func(b string, down bool) error
	wheel  func(dy, dx int) error
	keys   func(vks []uint16) error
	osk    func() error
	now    func() time.Time
	dblMax func() time.Duration // the OS double-click time
	sleep  func(time.Duration)

	lastLeftClick time.Time // when the last left button-up was sent
}

var handCtl = newHandController()

func newHandController() *handController {
	return &handController{
		token:       randomHandToken(),
		buttonsDown: map[string]bool{},
		move:        platformHandMove,
		button:      platformHandButton,
		wheel:       platformHandWheel,
		keys:        platformHandKeys,
		osk:         platformHandOSK,
		now:         time.Now,
		dblMax:      platformDoubleClickTime,
		sleep:       time.Sleep,
	}
}

func randomHandToken() string {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%x", time.Now().UnixNano())
	}
	return hex.EncodeToString(b)
}

func (h *handController) Token() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.token
}

func (h *handController) pageAliveLocked() bool {
	return !h.lastPageSeen.IsZero() && h.now().Sub(h.lastPageSeen) < handPageAliveAfter
}

func (h *handController) startWatchdog() {
	h.watchdogOnce.Do(func() {
		go func() {
			t := time.NewTicker(250 * time.Millisecond)
			defer t.Stop()
			for range t.C {
				h.watchdogTick()
			}
		}()
	})
}

// watchdogTick releases held buttons when the page stops talking (tab crashed, camera froze,
// agent busy), so a lost pinch never leaves a drag stuck on the desktop.
func (h *handController) watchdogTick() {
	h.mu.Lock()
	stale := len(h.buttonsDown) > 0 && h.now().Sub(h.lastInput) > handButtonWatchdog
	h.mu.Unlock()
	if stale {
		h.releaseAll()
		runtimeState.RecordEvent("warn", "🖐 Hand Control: ปล่อยปุ่มเมาส์อัตโนมัติ (สัญญาณจากกล้องหาย)")
	}
}

func (h *handController) releaseAll() {
	h.mu.Lock()
	held := make([]string, 0, len(h.buttonsDown))
	for b := range h.buttonsDown {
		held = append(held, b)
	}
	h.buttonsDown = map[string]bool{}
	h.mu.Unlock()
	for _, b := range held {
		_ = h.button(b, false)
	}
}

// Start opens the gesture window (or re-arms it when it is already running).
func (h *handController) Start(arm bool) (map[string]interface{}, error) {
	h.startWatchdog()
	uiURL := runtimeState.LocalUIURL()
	if uiURL == "" {
		return nil, fmt.Errorf("local UI server is not running")
	}
	h.mu.Lock()
	h.stopRequested = false
	h.armed = arm
	alive := h.pageAliveLocked()
	recentlyLaunched := !h.launchedAt.IsZero() && h.now().Sub(h.launchedAt) < 12*time.Second
	if !alive && !recentlyLaunched {
		h.launchedAt = h.now()
	}
	h.mu.Unlock()

	if !alive && !recentlyLaunched {
		cmd, err := platformHandLaunch(uiURL+"/hand", handWindowW, handWindowH)
		if err != nil {
			h.setError(err)
		}
		if cmd != nil {
			h.mu.Lock()
			h.cmd = cmd
			h.mu.Unlock()
			go func() { _ = cmd.Wait() }()
		}
		go h.pinWindowOnTop()
		runtimeState.RecordEvent("info", "🖐 เปิด Hand Control (ควบคุม PC ด้วยมือ)")
	}
	return h.Status(), nil
}

func (h *handController) pinWindowOnTop() {
	if !h.pinOnTop() {
		return
	}
	deadline := time.Now().Add(20 * time.Second)
	for time.Now().Before(deadline) {
		if platformHandWindowTopmost(handWindowTitle) {
			return
		}
		time.Sleep(400 * time.Millisecond)
	}
}

func (h *handController) Stop() map[string]interface{} {
	h.mu.Lock()
	h.armed = false
	h.stopRequested = true
	cmd := h.cmd
	h.cmd = nil
	h.mu.Unlock()
	h.releaseAll()
	platformHandWindowClose(handWindowTitle)
	if cmd != nil && cmd.Process != nil {
		go func() {
			time.Sleep(1500 * time.Millisecond)
			_ = cmd.Process.Kill()
		}()
	}
	runtimeState.RecordEvent("info", "🖐 ปิด Hand Control แล้ว")
	return h.Status()
}

func (h *handController) SetArmed(armed bool) map[string]interface{} {
	h.mu.Lock()
	h.armed = armed
	h.mu.Unlock()
	if !armed {
		h.releaseAll()
	}
	return h.Status()
}

// HotkeyToggle backs Ctrl+Alt+H: a hardware kill switch that works even when the cursor is
// running away. Opens the window when it is closed, otherwise flips armed/disarmed.
func (h *handController) HotkeyToggle() {
	h.mu.Lock()
	alive := h.pageAliveLocked()
	armed := h.armed
	h.mu.Unlock()
	if !alive {
		_, _ = h.Start(true)
		notifyDesktopBalloon("🖐 Hand Control", "กำลังเปิดกล้อง… กด Ctrl+Alt+H อีกครั้งเพื่อหยุดชั่วคราว", "info")
		return
	}
	h.SetArmed(!armed)
	if armed {
		notifyDesktopBalloon("🖐 Hand Control — หยุดชั่วคราว", "มือไม่ควบคุมเมาส์แล้ว กด Ctrl+Alt+H เพื่อเปิดอีกครั้ง", "warning")
	} else {
		notifyDesktopBalloon("🖐 Hand Control — ทำงาน", "ใช้มือควบคุมเมาส์ได้แล้ว", "info")
	}
}

func (h *handController) setError(err error) {
	if err == nil {
		return
	}
	h.mu.Lock()
	h.lastError = err.Error()
	h.mu.Unlock()
}

func (h *handController) Status() map[string]interface{} {
	h.mu.Lock()
	defer h.mu.Unlock()
	held := make([]string, 0, len(h.buttonsDown))
	for b := range h.buttonsDown {
		held = append(held, b)
	}
	lastSeen := ""
	if !h.lastPageSeen.IsZero() {
		lastSeen = h.lastPageSeen.UTC().Format(time.RFC3339)
	}
	return map[string]interface{}{
		"supported":    handInputSupported(),
		"running":      h.pageAliveLocked(),
		"armed":        h.armed,
		"lastPageSeen": lastSeen,
		"fps":          h.meta.FPS,
		"hands":        h.meta.Hands,
		"gesture":      h.meta.Gesture,
		"mode":         h.meta.Mode,
		"buttonsDown":  held,
		"eventsTotal":  h.eventsTotal,
		"actionsTotal": h.actionsTotal,
		"lastAction":   h.lastAction,
		"lastError":    h.lastError,
		"hotkey":       "Ctrl+Alt+H",
	}
}

// HandleInput applies one ordered batch from the page and reports the state the page must follow.
func (h *handController) HandleInput(events []handEvent, meta *handPageMeta) map[string]interface{} {
	h.startWatchdog()
	h.mu.Lock()
	h.lastPageSeen = h.now()
	if meta != nil {
		h.meta = *meta
	}
	armed := h.armed
	stop := h.stopRequested
	primaryOnly := h.primaryOnly
	if len(events) > 0 {
		h.lastInput = h.now()
	}
	h.mu.Unlock()

	if stop {
		return map[string]interface{}{"ok": true, "armed": false, "stop": true}
	}
	if len(events) > maxHandEventsBatch {
		events = events[len(events)-maxHandEventsBatch:]
	}
	applied := 0
	var firstErr error
	for _, ev := range events {
		if !armed && ev.T != "release" {
			continue
		}
		if err := h.applyEvent(ev, primaryOnly); err != nil {
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		applied++
	}
	h.mu.Lock()
	h.eventsTotal += int64(applied)
	if firstErr != nil {
		h.lastError = firstErr.Error()
	}
	h.mu.Unlock()

	resp := map[string]interface{}{"ok": firstErr == nil, "armed": armed, "applied": applied}
	if firstErr != nil {
		resp["error"] = firstErr.Error()
	}
	if cx, cy, ok := platformHandCursor(); ok {
		resp["cursor"] = map[string]float64{"x": cx, "y": cy}
	}
	return resp
}

func (h *handController) applyEvent(ev handEvent, primaryOnly bool) error {
	switch ev.T {
	case "move":
		if math.IsNaN(ev.X) || math.IsNaN(ev.Y) {
			return fmt.Errorf("bad move")
		}
		return h.move(clamp01(ev.X), clamp01(ev.Y), primaryOnly)
	case "down", "up":
		if ev.B != "left" && ev.B != "right" && ev.B != "middle" {
			return fmt.Errorf("bad button %q", ev.B)
		}
		down := ev.T == "down"
		h.mu.Lock()
		was := h.buttonsDown[ev.B]
		if down {
			h.buttonsDown[ev.B] = true
		} else {
			delete(h.buttonsDown, ev.B)
		}
		h.mu.Unlock()
		if !down && !was {
			return nil // never send an orphan button-up
		}
		if err := h.button(ev.B, down); err != nil {
			return err
		}
		if ev.B == "left" && !down {
			h.mu.Lock()
			h.lastLeftClick = h.now()
			h.mu.Unlock()
		}
		return nil
	case "dbl":
		return h.doubleClick()
	case "wheel":
		dy := clampInt(ev.DY, -1200, 1200)
		dx := clampInt(ev.DX, -1200, 1200)
		if dy == 0 && dx == 0 {
			return nil
		}
		return h.wheel(dy, dx)
	case "action":
		return h.runAction(ev.Name)
	case "release":
		h.releaseAll()
		return nil
	}
	return fmt.Errorf("unknown event %q", ev.T)
}

// doubleClick completes a double click at the cursor. The page sends it when the second tap starts;
// if the previous left click is still inside the OS double-click time one more click finishes the
// pair, otherwise a full pair is sent, so the target always gets a real double click.
func (h *handController) doubleClick() error {
	h.mu.Lock()
	held := h.buttonsDown["left"]
	recent := !h.lastLeftClick.IsZero() && h.now().Sub(h.lastLeftClick) < h.dblMax()-60*time.Millisecond
	h.mu.Unlock()
	if held {
		return fmt.Errorf("double click while the left button is held")
	}
	clicks := 2
	if recent {
		clicks = 1
	}
	for i := 0; i < clicks; i++ {
		if i > 0 && h.sleep != nil {
			h.sleep(25 * time.Millisecond)
		}
		if err := h.button("left", true); err != nil {
			return err
		}
		if err := h.button("left", false); err != nil {
			return err
		}
	}
	h.mu.Lock()
	h.lastLeftClick = time.Time{} // a third tap starts a fresh click
	h.mu.Unlock()
	return nil
}

func (h *handController) runAction(name string) error {
	name = strings.TrimSpace(name)
	if name == "" || name == "none" {
		return nil
	}
	var err error
	if name == "osk" {
		err = h.osk()
	} else if vks, ok := handActionKeys[name]; ok {
		h.releaseAll()
		err = h.keys(vks)
	} else {
		return fmt.Errorf("unknown action %q", name)
	}
	if err == nil {
		h.mu.Lock()
		h.actionsTotal++
		h.lastAction = name + " @ " + h.now().Format("15:04:05")
		h.mu.Unlock()
	}
	return err
}

func clampInt(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// ---- settings (stored next to the agent so they survive the per-port browser origin) ----

func handSettingsPath() string {
	dir := runtimeState.InstallDir()
	if dir == "" {
		dir = getDefaultInstallDir()
	}
	return filepath.Join(dir, "hand-control.json")
}

func loadHandSettings() json.RawMessage {
	b, err := os.ReadFile(handSettingsPath())
	if err != nil || len(b) == 0 || !json.Valid(b) {
		return json.RawMessage("{}")
	}
	return json.RawMessage(b)
}

func saveHandSettings(raw []byte) error {
	if len(raw) > maxHandSettingsLen {
		return fmt.Errorf("settings too large")
	}
	var obj map[string]interface{}
	if err := json.Unmarshal(raw, &obj); err != nil {
		return fmt.Errorf("settings must be a JSON object")
	}
	if err := os.MkdirAll(filepath.Dir(handSettingsPath()), 0755); err != nil {
		return err
	}
	if err := os.WriteFile(handSettingsPath(), raw, 0600); err != nil {
		return err
	}
	handCtl.applySettings(obj)
	return nil
}

func (h *handController) applySettings(obj map[string]interface{}) {
	h.mu.Lock()
	h.primaryOnly = getString(obj, "screen", "all") == "primary"
	h.mu.Unlock()
}

func (h *handController) pinOnTop() bool {
	var obj map[string]interface{}
	_ = json.Unmarshal(loadHandSettings(), &obj)
	return getBool(obj, "pinOnTop", true)
}

// MaybeAutoStart opens Hand Control after login when the user ticked "start with Windows".
func (h *handController) MaybeAutoStart(stopCh <-chan struct{}) {
	var obj map[string]interface{}
	_ = json.Unmarshal(loadHandSettings(), &obj)
	h.applySettings(obj)
	if !getBool(obj, "autoStart", false) || !handInputSupported() {
		return
	}
	select {
	case <-stopCh:
		return
	case <-time.After(8 * time.Second):
	}
	_, _ = h.Start(getBool(obj, "autoArm", false))
}

// ---- loopback HTTP ----

// isLoopbackHost blocks DNS-rebinding: a page that rebinds its own name to 127.0.0.1 still sends
// its own Host header, so it can neither read the token-bearing page nor call the input API.
func isLoopbackHost(r *http.Request) bool {
	host := r.Host
	if hh, _, err := net.SplitHostPort(host); err == nil {
		host = hh
	}
	host = strings.ToLower(strings.Trim(host, "[]"))
	return host == "127.0.0.1" || host == "localhost" || host == "::1"
}

func handTokenOK(r *http.Request) bool {
	got := r.Header.Get("X-Hand-Token")
	want := handCtl.Token()
	return got != "" && subtle.ConstantTimeCompare([]byte(got), []byte(want)) == 1
}

func handGuard(w http.ResponseWriter, r *http.Request, method string, needToken bool) bool {
	if r.Method != method {
		writeLocalJSON(w, http.StatusMethodNotAllowed, map[string]interface{}{"ok": false, "error": "method not allowed"})
		return false
	}
	if !isLoopbackHost(r) || !isLoopbackOriginAllowed(r) {
		writeLocalJSON(w, http.StatusForbidden, map[string]interface{}{"ok": false, "error": "origin not allowed"})
		return false
	}
	if needToken && !handTokenOK(r) {
		writeLocalJSON(w, http.StatusForbidden, map[string]interface{}{"ok": false, "error": "bad token", "reload": true})
		return false
	}
	return true
}

func registerHandRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/hand", func(w http.ResponseWriter, r *http.Request) {
		if !isLoopbackHost(r) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		page := bytes.Replace(handControlHTML, []byte("__HAND_TOKEN__"), []byte(handCtl.Token()), 1)
		page = bytes.Replace(page, []byte("__AGENT_VERSION__"), []byte(AgentVersion), 1)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Frame-Options", "DENY")
		_, _ = w.Write(page)
	})

	mux.HandleFunc("/hand/engine.js", func(w http.ResponseWriter, r *http.Request) {
		if !isLoopbackHost(r) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(handEngineJS)
	})

	mux.HandleFunc("/api/hand/input", func(w http.ResponseWriter, r *http.Request) {
		if !handGuard(w, r, http.MethodPost, true) {
			return
		}
		var body struct {
			Events []handEvent   `json:"events"`
			Meta   *handPageMeta `json:"meta"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64*1024)).Decode(&body); err != nil {
			writeLocalJSON(w, http.StatusBadRequest, map[string]interface{}{"ok": false, "error": "invalid json"})
			return
		}
		writeLocalJSON(w, http.StatusOK, handCtl.HandleInput(body.Events, body.Meta))
	})

	mux.HandleFunc("/api/hand/status", func(w http.ResponseWriter, r *http.Request) {
		if !handGuard(w, r, http.MethodGet, false) {
			return
		}
		st := handCtl.Status()
		st["ok"] = true
		writeLocalJSON(w, http.StatusOK, st)
	})

	mux.HandleFunc("/api/hand/settings", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			if !handGuard(w, r, http.MethodGet, false) {
				return
			}
			writeLocalJSON(w, http.StatusOK, map[string]interface{}{"ok": true, "settings": loadHandSettings()})
			return
		}
		if !handGuard(w, r, http.MethodPost, false) {
			return
		}
		var raw json.RawMessage
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxHandSettingsLen)).Decode(&raw); err != nil {
			writeLocalJSON(w, http.StatusBadRequest, map[string]interface{}{"ok": false, "error": "invalid json"})
			return
		}
		if err := saveHandSettings(raw); err != nil {
			writeLocalJSON(w, http.StatusBadRequest, map[string]interface{}{"ok": false, "error": err.Error()})
			return
		}
		writeLocalJSON(w, http.StatusOK, map[string]interface{}{"ok": true})
	})

	mux.HandleFunc("/api/hand/arm", func(w http.ResponseWriter, r *http.Request) {
		if !handGuard(w, r, http.MethodPost, false) {
			return
		}
		var body struct {
			Armed *bool `json:"armed"`
		}
		_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body)
		h := handCtl.Status()
		next := !(h["armed"].(bool))
		if body.Armed != nil {
			next = *body.Armed
		}
		st := handCtl.SetArmed(next)
		st["ok"] = true
		writeLocalJSON(w, http.StatusOK, st)
	})

	mux.HandleFunc("/api/hand/start", func(w http.ResponseWriter, r *http.Request) {
		if !handGuard(w, r, http.MethodPost, false) {
			return
		}
		var body struct {
			Arm *bool `json:"arm"`
		}
		_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body)
		arm := true
		if body.Arm != nil {
			arm = *body.Arm
		}
		st, err := handCtl.Start(arm)
		if err != nil {
			writeLocalJSON(w, http.StatusConflict, map[string]interface{}{"ok": false, "error": err.Error()})
			return
		}
		st["ok"] = true
		writeLocalJSON(w, http.StatusOK, st)
	})

	mux.HandleFunc("/api/hand/stop", func(w http.ResponseWriter, r *http.Request) {
		if !handGuard(w, r, http.MethodPost, false) {
			return
		}
		st := handCtl.Stop()
		st["ok"] = true
		writeLocalJSON(w, http.StatusOK, st)
	})
}

// executeHandCommand handles hub actions hand.start / hand.stop / hand.arm / hand.status.
func executeHandCommand(action string, p map[string]interface{}) (map[string]interface{}, error) {
	switch action {
	case "hand.start":
		return handCtl.Start(getBool(p, "arm", true))
	case "hand.stop":
		return handCtl.Stop(), nil
	case "hand.arm":
		return handCtl.SetArmed(getBool(p, "armed", true)), nil
	case "hand.status":
		return handCtl.Status(), nil
	}
	return nil, fmt.Errorf("unknown action: %s", action)
}

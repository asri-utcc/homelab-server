//go:build windows

package main

import (
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"
)

// Native input injection for Hand Control (SendInput, no CGO).
// Injected input obeys UIPI: windows of elevated (admin) apps, UAC prompts and the lock screen
// ignore it unless the agent itself runs elevated.

var (
	procSendInput        = user32.NewProc("SendInput")
	procGetSystemMetrics = user32.NewProc("GetSystemMetrics")
	procGetDoubleClick   = user32.NewProc("GetDoubleClickTime")
	procFindWindowW      = user32.NewProc("FindWindowW")
	procSetWindowPos     = user32.NewProc("SetWindowPos")
	procRegisterHotKey   = user32.NewProc("RegisterHotKey")
	procUnregisterHotKey = user32.NewProc("UnregisterHotKey")
)

const (
	inputMouse    = 0
	inputKeyboard = 1

	mouseeventfMove       = 0x0001
	mouseeventfLeftDown   = 0x0002
	mouseeventfLeftUp     = 0x0004
	mouseeventfRightDown  = 0x0008
	mouseeventfRightUp    = 0x0010
	mouseeventfMiddleDown = 0x0020
	mouseeventfMiddleUp   = 0x0040
	mouseeventfWheel      = 0x0800
	mouseeventfHWheel     = 0x1000
	mouseeventfVirtualDsk = 0x4000
	mouseeventfAbsolute   = 0x8000

	keyeventfExtendedKey = 0x0001
	keyeventfKeyUp       = 0x0002

	smCxScreen        = 0
	smCyScreen        = 1
	smXVirtualScreen  = 76
	smYVirtualScreen  = 77
	smCxVirtualScreen = 78
	smCyVirtualScreen = 79

	swpNoSize     = 0x0001
	swpNoMove     = 0x0002
	swpNoActivate = 0x0010
	hwndTopmost   = ^uintptr(0) // (HWND)-1

	wmClose  = 0x0010
	wmHotkey = 0x0312

	modAlt      = 0x0001
	modControl  = 0x0002
	modNoRepeat = 0x4000
)

type winMouseInput struct {
	Dx        int32
	Dy        int32
	MouseData uint32
	Flags     uint32
	Time      uint32
	ExtraInfo uintptr
}

// winKeybdInput is padded to the size of MOUSEINPUT, the largest member of the INPUT union.
type winKeybdInput struct {
	Vk        uint16
	Scan      uint16
	Flags     uint32
	Time      uint32
	ExtraInfo uintptr
	_         [8]byte
}

type winMouseINPUT struct {
	Type uint32
	Mi   winMouseInput
}

type winKeybdINPUT struct {
	Type uint32
	Ki   winKeybdInput
}

// Extended-key VKs: arrows, nav block, Win keys and the media/browser keys.
var extendedVKs = map[uint16]bool{
	0x21: true, 0x22: true, 0x23: true, 0x24: true, 0x25: true, 0x26: true, 0x27: true, 0x28: true,
	0x2D: true, 0x2E: true, 0x5B: true, 0x5C: true,
	0xA6: true, 0xA7: true, 0xAD: true, 0xAE: true, 0xAF: true, 0xB0: true, 0xB1: true, 0xB2: true, 0xB3: true,
}

func sendMouseInputs(items []winMouseInput) error {
	if len(items) == 0 {
		return nil
	}
	buf := make([]winMouseINPUT, len(items))
	for i := range items {
		buf[i] = winMouseINPUT{Type: inputMouse, Mi: items[i]}
	}
	n, _, err := procSendInput.Call(uintptr(len(buf)), uintptr(unsafe.Pointer(&buf[0])), unsafe.Sizeof(buf[0]))
	if int(n) != len(buf) {
		return fmt.Errorf("SendInput mouse: %v", err)
	}
	return nil
}

func sendKeyInputs(items []winKeybdInput) error {
	if len(items) == 0 {
		return nil
	}
	buf := make([]winKeybdINPUT, len(items))
	for i := range items {
		buf[i] = winKeybdINPUT{Type: inputKeyboard, Ki: items[i]}
	}
	n, _, err := procSendInput.Call(uintptr(len(buf)), uintptr(unsafe.Pointer(&buf[0])), unsafe.Sizeof(buf[0]))
	if int(n) != len(buf) {
		return fmt.Errorf("SendInput keyboard: %v", err)
	}
	return nil
}

func getSystemMetric(idx int) int {
	r, _, _ := procGetSystemMetrics.Call(uintptr(idx))
	return int(int32(r))
}

func handScreenRects() (virt, primary handRect) {
	virt = handRect{X: getSystemMetric(smXVirtualScreen), Y: getSystemMetric(smYVirtualScreen), W: getSystemMetric(smCxVirtualScreen), H: getSystemMetric(smCyVirtualScreen)}
	primary = handRect{X: 0, Y: 0, W: getSystemMetric(smCxScreen), H: getSystemMetric(smCyScreen)}
	if virt.W <= 0 || virt.H <= 0 {
		virt = primary
	}
	return virt, primary
}

func handInputSupported() bool { return true }

func platformDoubleClickTime() time.Duration {
	r, _, _ := procGetDoubleClick.Call()
	if r == 0 || r > 5000 {
		return 500 * time.Millisecond
	}
	return time.Duration(r) * time.Millisecond
}

func platformHandMove(nx, ny float64, primaryOnly bool) error {
	virt, primary := handScreenRects()
	target := virt
	if primaryOnly {
		target = primary
	}
	px := float64(target.X) + clamp01(nx)*float64(target.W-1)
	py := float64(target.Y) + clamp01(ny)*float64(target.H-1)
	ax := int32(math.Round((px - float64(virt.X)) * 65535 / math.Max(1, float64(virt.W-1))))
	ay := int32(math.Round((py - float64(virt.Y)) * 65535 / math.Max(1, float64(virt.H-1))))
	return sendMouseInputs([]winMouseInput{{Dx: ax, Dy: ay, Flags: mouseeventfMove | mouseeventfAbsolute | mouseeventfVirtualDsk}})
}

func platformHandButton(button string, down bool) error {
	var flag uint32
	switch button {
	case "left":
		flag = mouseeventfLeftUp
		if down {
			flag = mouseeventfLeftDown
		}
	case "right":
		flag = mouseeventfRightUp
		if down {
			flag = mouseeventfRightDown
		}
	case "middle":
		flag = mouseeventfMiddleUp
		if down {
			flag = mouseeventfMiddleDown
		}
	default:
		return fmt.Errorf("unknown button %q", button)
	}
	return sendMouseInputs([]winMouseInput{{Flags: flag}})
}

func platformHandWheel(dy, dx int) error {
	items := make([]winMouseInput, 0, 2)
	if dy != 0 {
		items = append(items, winMouseInput{MouseData: uint32(int32(dy)), Flags: mouseeventfWheel})
	}
	if dx != 0 {
		items = append(items, winMouseInput{MouseData: uint32(int32(dx)), Flags: mouseeventfHWheel})
	}
	return sendMouseInputs(items)
}

// platformHandKeys presses the VKs in order and releases them in reverse (a chord like Win+Tab).
func platformHandKeys(vks []uint16) error {
	if len(vks) == 0 {
		return nil
	}
	items := make([]winKeybdInput, 0, len(vks)*2)
	for _, vk := range vks {
		var f uint32
		if extendedVKs[vk] {
			f |= keyeventfExtendedKey
		}
		items = append(items, winKeybdInput{Vk: vk, Flags: f})
	}
	for i := len(vks) - 1; i >= 0; i-- {
		f := uint32(keyeventfKeyUp)
		if extendedVKs[vks[i]] {
			f |= keyeventfExtendedKey
		}
		items = append(items, winKeybdInput{Vk: vks[i], Flags: f})
	}
	return sendKeyInputs(items)
}

func platformHandCursor() (float64, float64, bool) {
	var pt winPoint
	r, _, _ := procGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
	if r == 0 {
		return 0, 0, false
	}
	virt, _ := handScreenRects()
	return clamp01(float64(int(pt.X)-virt.X) / math.Max(1, float64(virt.W-1))),
		clamp01(float64(int(pt.Y)-virt.Y) / math.Max(1, float64(virt.H-1))), true
}

// platformHandOSK opens the Windows on-screen keyboard. osk.exe carries a uiAccess manifest, so it
// must go through ShellExecute (cmd start) rather than CreateProcess.
func platformHandOSK() error {
	cmd := exec.Command("cmd.exe", "/c", "start", "", "osk.exe")
	cmd.SysProcAttr = hideWindowAttr()
	return cmd.Start()
}

func findWindowByTitle(title string) uintptr {
	p, err := syscall.UTF16PtrFromString(title)
	if err != nil {
		return 0
	}
	h, _, _ := procFindWindowW.Call(0, uintptr(unsafe.Pointer(p)))
	return h
}

func platformHandWindowTopmost(title string) bool {
	h := findWindowByTitle(title)
	if h == 0 {
		return false
	}
	procSetWindowPos.Call(h, hwndTopmost, 0, 0, 0, 0, swpNoMove|swpNoSize|swpNoActivate)
	return true
}

func platformHandWindowClose(title string) bool {
	h := findWindowByTitle(title)
	if h == 0 {
		return false
	}
	procPostMessageW.Call(h, wmClose, 0, 0)
	return true
}

func platformHandWindowPosition(w, h int) (int, int) {
	_, primary := handScreenRects()
	x := primary.W - w - 16
	y := primary.H - h - 56
	if x < 0 {
		x = 0
	}
	if y < 0 {
		y = 0
	}
	return x, y
}

// platformHandLaunch opens the gesture page in its own Edge/Chrome app window. A separate profile
// makes it a separate browser process so the anti-throttling switches apply (the camera loop must
// keep running while other windows cover it); --use-fake-ui-for-media-stream auto-grants the
// camera, which is safe because this profile only ever loads the loopback page.
func platformHandLaunch(pageURL string, w, h int) (*exec.Cmd, error) {
	browser := findAppModeBrowserWindows()
	if browser == "" {
		openURLInBrowser(pageURL)
		return nil, nil
	}
	profileDir := ""
	if localAppData := os.Getenv("LOCALAPPDATA"); localAppData != "" {
		profileDir = filepath.Join(localAppData, "HomelabAgent", "hand-profile")
	}
	x, y := platformHandWindowPosition(w, h)
	args := buildAppLaunchArgs(pageURL, profileDir,
		fmt.Sprintf("--window-size=%d,%d", w, h),
		fmt.Sprintf("--window-position=%d,%d", x, y),
		"--disable-background-timer-throttling",
		"--disable-renderer-backgrounding",
		"--disable-backgrounding-occluded-windows",
		"--use-fake-ui-for-media-stream",
		"--autoplay-policy=no-user-gesture-required",
	)
	cmd := exec.Command(browser, args...)
	if err := cmd.Start(); err != nil {
		openURLInBrowser(pageURL)
		return nil, err
	}
	return cmd, nil
}

func registerHandHotkey(hwnd uintptr) bool {
	r, _, _ := procRegisterHotKey.Call(hwnd, 0x4844, modControl|modAlt|modNoRepeat, uintptr('H'))
	return r != 0
}

func unregisterHandHotkey(hwnd uintptr) {
	procUnregisterHotKey.Call(hwnd, 0x4844)
}

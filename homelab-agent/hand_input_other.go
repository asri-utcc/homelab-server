//go:build !windows

package main

import (
	"errors"
	"os/exec"
	"time"
)

var errHandInputUnsupported = errors.New("hand control input injection is only implemented on Windows")

func handInputSupported() bool { return false }

func platformDoubleClickTime() time.Duration { return 500 * time.Millisecond }

func platformHandMove(nx, ny float64, primaryOnly bool) error { return errHandInputUnsupported }

func platformHandButton(button string, down bool) error { return errHandInputUnsupported }

func platformHandWheel(dy, dx int) error { return errHandInputUnsupported }

func platformHandKeys(vks []uint16) error { return errHandInputUnsupported }

func platformHandCursor() (float64, float64, bool) { return 0, 0, false }

func platformHandOSK() error { return errHandInputUnsupported }

func platformHandWindowTopmost(title string) bool { return false }

func platformHandWindowClose(title string) bool { return false }

func platformHandLaunch(pageURL string, w, h int) (*exec.Cmd, error) {
	openURLInBrowser(pageURL)
	return nil, nil
}

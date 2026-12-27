//go:build windows

package main

import (
	"runtime"
	"testing"
	"unsafe"
)

// SendInput rejects the whole batch when cbSize differs from sizeof(INPUT).
func TestWinInputStructSizes(t *testing.T) {
	m, k := unsafe.Sizeof(winMouseINPUT{}), unsafe.Sizeof(winKeybdINPUT{})
	want := uintptr(40)
	if runtime.GOARCH == "386" {
		want = 28
	}
	if m != want || k != want {
		t.Fatalf("INPUT sizes mouse=%d keyboard=%d, want %d", m, k, want)
	}
}

func TestHandScreenMetricsSane(t *testing.T) {
	virt, primary := handScreenRects()
	if primary.W <= 0 || primary.H <= 0 || virt.W < primary.W {
		t.Skipf("no interactive desktop (virt=%+v primary=%+v)", virt, primary)
	}
}

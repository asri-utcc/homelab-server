"""Setup script for the WhisperX worker environment in LAB_CACHE_DIR."""
# If you change this file, bump SETUP_REV in scripts/stt-offload as well.

import os
import subprocess
import sys

SETUP_REV = "4"
PY_VERSION = "3.11"
PKGS = [
    "setuptools<81",
    "torch==2.5.1",
    "torchaudio==2.5.1",
    "transformers==4.48.3",
    "whisperx==3.4.2",
    "pythainlp",
    "scikit-learn",
    "speechbrain>=1.0",
    "av",
]


def _progress(pct: int, msg: str) -> None:
    print(f"LAB_PROGRESS {pct} {msg}", flush=True)


def _run(cmd: list[str], env: dict[str, str]) -> None:
    subprocess.run(cmd, check=True, env=env)


def main() -> None:
    cache = os.environ.get("LAB_CACHE_DIR") or os.getcwd()
    env = os.environ.copy()
    env["UV_CACHE_DIR"] = os.path.join(cache, "uv-cache")
    env["UV_PYTHON_INSTALL_DIR"] = os.path.join(cache, "uv-python")
    env["UV_LINK_MODE"] = "copy"

    is_win = os.name == "nt"
    boot = os.path.join(cache, "boot")
    boot_py = os.path.join(boot, "Scripts", "python.exe") if is_win else os.path.join(boot, "bin", "python")
    venv = os.path.join(cache, "venv")
    venv_py = os.path.join(venv, "Scripts", "python.exe") if is_win else os.path.join(venv, "bin", "python")

    try:
        _progress(10, "Checking bootstrap venv and uv")
        if not os.path.exists(boot_py):
            _run([sys.executable, "-m", "venv", boot], env)
            _run([boot_py, "-m", "pip", "install", "-q", "-U", "pip", "uv"], env)

        _progress(30, f"Checking Python {PY_VERSION} venv")
        if not os.path.exists(venv_py):
            _run([boot_py, "-m", "uv", "venv", "--python", PY_VERSION, venv], env)

        _progress(55, "Installing WhisperX and dependencies")
        pip_cmd = [boot_py, "-m", "uv", "pip", "install", "--python", venv_py, *PKGS]
        if not is_win:
            pip_cmd.extend([
                "--extra-index-url",
                "https://download.pytorch.org/whl/cpu",
                "--index-strategy",
                "unsafe-best-match",
            ])
        _run(pip_cmd, env)

        _progress(90, "Verifying installed packages")
        check_code = (
            "import importlib;"
            "[importlib.import_module(m) for m in ('torch','whisperx','pythainlp','sklearn','speechbrain','av')];"
            "import torch;print('ok torch',torch.__version__)"
        )
        _run([venv_py, "-c", check_code], env)
        _progress(100, "Setup complete")
    except subprocess.CalledProcessError as exc:
        print(f"Setup failed (exit {exc.returncode}): {exc}", file=sys.stderr, flush=True)
        sys.exit(1)
    except Exception as exc:
        print(f"Setup error: {exc}", file=sys.stderr, flush=True)
        sys.exit(1)


if __name__ == "__main__":
    main()

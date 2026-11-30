"""Installed release paths and host tools shared by the verification scripts."""
from __future__ import annotations

import os
from pathlib import Path
import shutil
import subprocess
import sys
import tomllib

ROOT = Path(__file__).resolve().parents[1]


def workspace_manifest() -> Path | None:
    """The silk.toml of the workspace that lists this package as a member, if any."""
    for directory in ROOT.parents:
        manifest = directory / "silk.toml"
        if not manifest.is_file():
            continue
        table = tomllib.loads(manifest.read_text()).get("workspace")
        if table and ROOT.resolve() in {(directory / member).resolve() for member in table.get("members", [])}:
            return manifest
    return None


def release_version() -> str:
    """The Silk version this package builds with: the workspace's pin, else its own."""
    workspace = workspace_manifest()
    if workspace:
        return tomllib.loads(workspace.read_text())["workspace"]["silk-version"]
    return tomllib.loads((ROOT / "silk.toml").read_text())["package"]["silk-version"]


def host_target() -> str:
    """The LLVM triple `silk build` targets on this host (its build/<triple> directory)."""
    machine = os.uname().machine
    arch = {"arm64": "aarch64", "aarch64": "aarch64", "x86_64": "x86_64", "AMD64": "x86_64"}[machine]
    if sys.platform == "darwin":
        return f"{arch}-apple-darwin"
    return f"{arch}-unknown-linux-gnu"


def silk_output() -> Path:
    """Where `silk build` writes: the build/ directory of the workspace that lists this package,
    or this package's own build/ directory."""
    workspace = workspace_manifest()
    return workspace.parent / "build" if workspace else ROOT / "build"


def release_dir() -> Path:
    """The release output directory, <output>/<target>/release."""
    return silk_output() / host_target() / "release"


def release_binary() -> Path:
    return release_dir() / "silkjs-engine"


def compiler_path() -> Path:
    home = Path(os.environ.get("SILK_HOME") or "~/.silk").expanduser().resolve()
    return home / "toolchains" / release_version() / "bin/silkc"


def stdlib_path() -> Path:
    return compiler_path().parent.parent / "lib/silk/stdlib"


def clang_path() -> str:
    override = os.environ.get("SILK_CLANG")
    if override:
        return shutil.which(override) or str(Path(override).expanduser().resolve())
    version = str(tomllib.loads((ROOT / "upstream.toml").read_text())["silk-toolchain"]["clang-version"])
    major = version.split(".", 1)[0]
    candidates = [f"clang-{major}", f"/usr/lib/llvm-{major}/bin/clang"]
    if sys.platform == "darwin":
        candidates += [f"/opt/homebrew/opt/llvm@{major}/bin/clang", "/opt/homebrew/opt/llvm/bin/clang"]
    candidates.append("clang")
    for candidate in candidates:
        executable = shutil.which(candidate)
        if executable:
            return executable
    raise SystemExit(f"Clang {version} is required; install it or set SILK_CLANG")


def sdkroot() -> str | None:
    if sys.platform != "darwin":
        return None
    return os.environ.get("SDKROOT") or subprocess.check_output(
        ["xcrun", "--sdk", "macosx", "--show-sdk-path"], text=True
    ).strip()


def host_environment() -> dict[str, str]:
    environment = dict(os.environ, SILK_CLANG=clang_path())
    sdk = sdkroot()
    if sdk:
        environment["SDKROOT"] = sdk
    else:
        environment.pop("SDKROOT", None)
    return environment

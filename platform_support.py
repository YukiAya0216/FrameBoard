"""Operating system helpers used by the local server and the detached worker."""
import contextlib
import os
from pathlib import Path
import shutil
import signal
import subprocess
import time

WINDOWS = os.name == 'nt'
CHILD = {'creationflags': subprocess.CREATE_NO_WINDOW} if WINDOWS else {'start_new_session': True}


@contextlib.contextmanager
def exclusive(path):
    with path.open('a+b') as fd:
        if WINDOWS:
            import msvcrt
            fd.seek(0)
            while True:
                try:
                    msvcrt.locking(fd.fileno(), msvcrt.LK_NBLCK, 1)
                    break
                except PermissionError:
                    time.sleep(0.05)
        else:
            import fcntl
            fcntl.flock(fd, fcntl.LOCK_EX)
        try:
            yield
        finally:
            if WINDOWS:
                fd.seek(0)
                msvcrt.locking(fd.fileno(), msvcrt.LK_UNLCK, 1)


def alive(pid):
    if WINDOWS:
        # os.kill(pid, 0) can terminate a Windows process. Only query its handle.
        import ctypes
        from ctypes import wintypes
        k = ctypes.WinDLL('kernel32', use_last_error=True)
        k.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
        k.OpenProcess.restype = wintypes.HANDLE
        k.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD)
        k.CloseHandle.argtypes = (wintypes.HANDLE,)
        h = k.OpenProcess(0x100000, False, pid)
        if not h:
            return ctypes.get_last_error() == 5
        try:
            return k.WaitForSingleObject(h, 0) == 258
        finally:
            k.CloseHandle(h)
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False


def stop_tree(p):
    if p.poll() is not None:
        return
    if WINDOWS:
        taskkill = Path(os.environ['SystemRoot']) / 'System32' / 'taskkill.exe'
        subprocess.run([str(taskkill), '/PID', str(p.pid), '/T', '/F'],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **CHILD)
        if p.poll() is None:
            p.kill()
    else:
        try:
            os.killpg(p.pid, signal.SIGTERM)
            p.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(p.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    p.wait()


def executable():
    if WINDOWS:
        # Avoid ShellExecute and passing paths or notes through cmd.exe.
        folders = [s for s in os.get_exec_path() if s and Path(s).is_absolute()]
        folders += [str(Path.home()/'.local'/'bin'), str(Path.home()/'.codex'/'bin')]
        if os.getenv('APPDATA'):
            folders.append(str(Path(os.environ['APPDATA'])/'npm'))
        for folder in folders:
            root = Path(folder)
            binary = root/'codex.exe'
            if binary.is_file():
                return [str(binary)]
            entry = root/'node_modules'/'@openai'/'codex'/'bin'/'codex.js'
            if entry.is_file():
                node = next((Path(d)/'node.exe' for d in folders if (Path(d)/'node.exe').is_file()), None)
                if node:
                    return [str(node), str(entry)]
    else:
        path = shutil.which('codex')
        if not path:
            for app in ['Codex','ChatGPT']:
                embedded = Path('/Applications')/(app+'.app')/'Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
                if embedded.is_file() and os.access(embedded,os.X_OK):
                    return [str(embedded)]
        if path:
            return [path]
    raise ValueError('未找到 Codex CLI。请安装并登录自己的账号，重启帧记后再提交。逐帧审片和导出不需要登录。')

#!/data/data/com.termux/files/usr/bin/python3
import fcntl
import json
import os
import pty
import select
import signal
import struct
import sys
import termios
import threading


def set_winsize(fd, rows, cols):
    rows = max(4, min(int(rows), 500))
    cols = max(10, min(int(cols), 500))
    winsize = struct.pack("HHHH", rows, cols, 0, 0)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, winsize)


def emit(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "bash"
    cwd = sys.argv[2] if len(sys.argv) > 2 else os.environ.get("HOME", "/data/data/com.termux/files/home")
    cols = int(sys.argv[3]) if len(sys.argv) > 3 else 100
    rows = int(sys.argv[4]) if len(sys.argv) > 4 else 28

    if not os.path.isdir(cwd):
        cwd = os.environ.get("HOME", "/data/data/com.termux/files/home")

    if mode == "agy":
        cmd = ["/data/data/com.termux/files/usr/bin/agy"]
    else:
        cmd = ["/data/data/com.termux/files/usr/bin/bash", "-l"]

    pid, master_fd = pty.fork()
    if pid == 0:
        try:
            os.chdir(cwd)
        except OSError:
            pass
        os.environ["TERM"] = "xterm-256color"
        os.environ["COLORTERM"] = "truecolor"
        os.environ["LANG"] = os.environ.get("LANG", "en_US.UTF-8")
        os.execvp(cmd[0], cmd)
        os._exit(127)

    try:
        set_winsize(master_fd, rows, cols)
    except OSError:
        pass

    stop_event = threading.Event()

    def cleanup(signum=None, frame=None):
        stop_event.set()
        try:
            os.kill(pid, signal.SIGTERM)
        except OSError:
            pass

    signal.signal(signal.SIGTERM, cleanup)
    signal.signal(signal.SIGINT, cleanup)

    def read_stdin():
        for line in sys.stdin:
            if stop_event.is_set():
                break
            line = line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except Exception:
                continue
            mtype = msg.get("type")
            if mtype == "input":
                data = msg.get("data", "")
                if isinstance(data, str):
                    try:
                        os.write(master_fd, data.encode("utf-8", errors="ignore"))
                    except OSError:
                        break
            elif mtype == "resize":
                try:
                    set_winsize(master_fd, msg.get("rows", rows), msg.get("cols", cols))
                except OSError:
                    pass
            elif mtype == "kill":
                cleanup()
                break
        stop_event.set()

    stdin_thread = threading.Thread(target=read_stdin, daemon=True)
    stdin_thread.start()

    exit_code = 0
    try:
        while not stop_event.is_set():
            rlist, _, _ = select.select([master_fd], [], [], 0.2)
            if master_fd in rlist:
                try:
                    chunk = os.read(master_fd, 16384)
                except OSError:
                    break
                if not chunk:
                    break
                emit({"type": "output", "data": chunk.decode("utf-8", errors="replace")})
            wpid, status = os.waitpid(pid, os.WNOHANG)
            if wpid == pid:
                exit_code = os.waitstatus_to_exitcode(status)
                # Drain any remaining bytes
                try:
                    while True:
                        r2, _, _ = select.select([master_fd], [], [], 0.05)
                        if not r2:
                            break
                        rem = os.read(master_fd, 16384)
                        if not rem:
                            break
                        emit({"type": "output", "data": rem.decode("utf-8", errors="replace")})
                except OSError:
                    pass
                break
    finally:
        try:
            os.close(master_fd)
        except OSError:
            pass
        try:
            os.kill(pid, signal.SIGKILL)
        except OSError:
            pass
        try:
            os.waitpid(pid, os.WNOHANG)
        except OSError:
            pass
        emit({"type": "exit", "code": exit_code})


if __name__ == "__main__":
    main()

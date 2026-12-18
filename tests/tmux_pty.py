"""Run against an isolated real tmux server (requires a Unix PTY)."""
import fcntl
import os
from pathlib import Path
import pty
import shutil
import struct
import subprocess
import tempfile
import termios
import time

script = Path(__file__).resolve().parents[1] / 'src-tauri/src/tmux.sh'


def ctl(*args):
    return subprocess.check_output(['sh', str(script), *args], text=True).strip().splitlines()


def attach(target, exclusive=False):
    pid, fd = pty.fork()
    if not pid:
        fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack('HHHH', 28, 96, 0, 0))
        os.execvp('tmux', ['tmux', 'attach-session'] + (['-d'] if exclusive else []) + ['-t', target])
    clients.append((pid, fd))
    return fd


def wait_clients(count):
    for _ in range(80):
        rows = ctl('list')
        if len(rows) == 2 and rows[1].split('\t')[2] == str(count):
            return
        time.sleep(.05)
    raise AssertionError(rows)


with tempfile.TemporaryDirectory() as tmp:
    clients = []
    wrapper = Path(tmp) / 'tmux'
    wrapper.write_text('#!/bin/sh\nexec "' + shutil.which('tmux') + '" -S "$HOME/test.sock" "$@"\n')
    wrapper.chmod(0o700)
    os.environ['PATH'] = tmp + ':' + os.environ['PATH']
    os.environ.update(TMUX_TMPDIR=tmp, HOME=tmp, TERM='xterm-256color', SHELL='/usr/bin/bash')
    os.environ.pop('TMUX', None)
    try:
        assert len(ctl('list')) == 1
        subprocess.check_call(['tmux', 'new-session', '-d', '-s', 'outside', '-c', tmp, 'bash --norc -i'])
        row = ctl('list')[1].split('\t')
        target, created = row[0][1:], row[1]
        assert row[3] == 'outside'
        a = attach(row[0])
        wait_clients(1)
        b = attach(row[0])
        wait_clients(2)
        c = attach(row[0], True)
        wait_clients(1)
        os.write(c, b'sleep 1 && echo done > proof\r')
        time.sleep(.2)
        os.write(c, b'\x02d')
        wait_clients(0)
        time.sleep(1.3)
        assert (Path(tmp) / 'proof').read_text().strip() == 'done'
        assert ctl('rename', target, created, 'vision')[1].split('\t')[3] == 'vision'
        d = attach(row[0])
        wait_clients(1)
        assert ctl('kill', target, '1', '') == ['RV_GONE']
        assert len(ctl('kill', target, created, '')) == 1
        print('PASS discovery, shared attach, exclusive, detach, background completion, rename, reattach, stale kill and stop')
    finally:
        subprocess.run(['tmux', 'kill-server'], stderr=subprocess.DEVNULL)
        for pid, fd in clients:
            os.close(fd)
            os.waitpid(pid, 0)

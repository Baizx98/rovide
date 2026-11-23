import json
import os
import subprocess
import time
from glob import glob


def text(path):
    try:
        with open(path) as stream:
            return stream.read()
    except OSError:
        return ''


def counters():
    cpu = [int(n) for n in text('/proc/stat').splitlines()[0].split()[1:9]]
    network = {}
    for line in text('/proc/net/dev').splitlines()[2:]:
        name, _, fields = line.partition(':')
        cells = fields.split()
        if name.strip() != 'lo' and len(cells) >= 16:
            network[name.strip()] = (int(cells[0]), int(cells[8]))
    disks = {}
    for line in text('/proc/diskstats').splitlines():
        fields = line.split()
        if len(fields) < 14:
            continue
        name = fields[2]
        if name.startswith(('loop', 'ram', 'dm-', 'md', 'zram')) or not os.path.exists('/sys/block/' + name):
            continue
        disks[name] = (int(fields[5]) * 512, int(fields[9]) * 512)
    return sum(cpu), cpu[3] + cpu[4], network, disks


def rates(first, last, seconds):
    return [
        (name, int((pair[0] - first[name][0]) / seconds), int((pair[1] - first[name][1]) / seconds))
        for name, pair in sorted(last.items())
        if name in first and all(a >= b for a, b in zip(pair, first[name]))
    ][:64]


def command(args, seconds):
    try:
        return subprocess.check_output(args, stderr=subprocess.DEVNULL,
                                       timeout=seconds, text=True, errors='replace')
    except (OSError, subprocess.SubprocessError):
        return ''


def gpus():
    result = []
    read = command(['nvidia-smi', '--query-gpu=index,name,utilization.gpu',
                    '--format=csv,noheader,nounits'], 1.5)
    for line in read.splitlines()[:32]:
        if line.count(',') < 2:
            continue
        index, name, value = [value.strip() for value in line.split(',', 2)]
        result.append(dict(id='nvidia:' + index, name=name[:128],
                           percent=int(value) if value.isdigit() and int(value) <= 100 else None))
    for path in sorted(glob('/sys/class/drm/card[0-9]*/device/gpu_busy_percent'))[:32]:
        value = text(path).strip()
        if value.isdigit() and int(value) <= 100:
            card = path.split('/')[4]
            result.append(dict(id=card, name=card, percent=int(value)))
    return result


def mounts():
    report = command(['df', '-Pk', '-x', 'tmpfs', '-x', 'devtmpfs',
                      '-x', 'squashfs'], 1.5)
    volumes = []
    for line in report.splitlines()[1:]:
        fields = line.split(None, 5)
        if len(fields) != 6 or not all(x.isdigit() for x in fields[1:4]):
            continue
        device, total, used, available, _, mount = fields
        if int(total) > 0:
            volumes.append(dict(device=device[:256], mount=mount[:512], total=int(total)*1024,
                                used=int(used)*1024, available=int(available)*1024))
    return sorted(volumes, key=lambda volume: (volume['mount'] != '/', volume['mount']))[:64]


a = counters()
start = time.monotonic()
time.sleep(.35)
b = counters()
elapsed = max(.001, time.monotonic() - start)
total, idle = b[0]-a[0], b[1]-a[1]
memory = {line.split(':')[0]: int(line.split()[1])*1024
          for line in text('/proc/meminfo').splitlines()}
routes = [line.split() for line in text('/proc/net/route').splitlines()[1:]]
primary = next((row[0] for row in routes if len(row) > 1 and row[1] == '00000000'), None)
print(json.dumps(dict(
    cpuPercent=round(max(0, min(100, 100 * (1 - idle / total))), 1) if total > 0 else 0,
    memoryTotal=memory['MemTotal'],
    memoryUsed=memory['MemTotal'] - memory.get('MemAvailable', memory.get('MemFree', 0)),
    primaryInterface=primary,
    network=[dict(name=name, receive=rx, transmit=tx) for name, rx, tx in rates(a[2], b[2], elapsed)],
    disks=[dict(name=name, read=rd, write=wr) for name, rd, wr in rates(a[3], b[3], elapsed)],
    mounts=mounts(), gpus=gpus(),
)))

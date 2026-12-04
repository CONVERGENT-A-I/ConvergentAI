#!/usr/bin/env python3
"""
Clean Dec 4 AWS logs from ZLOGS.md + ZLOGS2.md into ZCLEAN_LOGS.md.
ZLOGS.md  = 01:06-01:15 stored newest-first inside the file.
ZLOGS2.md = 01:16-01:22 stored newest-first inside the file.
Each file is reversed independently (oldest-first), then concatenated.
"""
import json
import re

RAW_FILES = [
    r"c:\Users\Sherry\Documents\Convergent_AI\ZLOGS.md",
    r"c:\Users\Sherry\Documents\Convergent_AI\ZLOGS2.md",
]
OUT_FILE = r"c:\Users\Sherry\Documents\Convergent_AI\ZCLEAN_LOGS.md"

ROW_RE = re.compile(
    r'^\|\s*([\d]{4}-[\d]{2}-[\d]{2} [\d]{2}:[\d]{2}:[\d]{2}\.[\d]+)\s*\|\s*(\{.+\})\s*\|?\s*$'
)
ANSI_RE = re.compile(r'\x1b\[[0-9;]*m')

# Log content to discard — pure LiveKit SDK internal noise with zero diagnostic value
SKIP_PATTERNS = (
    "room_id:",    # continuation field printed on its own line by LiveKit SDK
    "job_id:",     # ditto
    "jobID:",      # ditto
    "Task.runTask:",           # task lifecycle noise
    "interim transcript",     # STT partial results, dozens per utterance
    "Running turn detector",  # EOU sub-step noise
)

def should_skip(msg: str) -> bool:
    s = msg.strip()
    for pat in SKIP_PATTERNS:
        if pat in s:
            return True
    return False

def extract_time_log(line):
    m = ROW_RE.match(line)
    if not m:
        return None
    ts = m.group(1)
    dot = ts.rfind(".")
    if dot >= 0:
        ts = ts[:dot + 4]
    try:
        obj = json.loads(m.group(2))
    except json.JSONDecodeError:
        return None
    log_msg = obj.get("log", "")
    return ts, log_msg

def main():
    all_entries = []

    for path in RAW_FILES:
        file_entries = []
        with open(path, encoding="utf-8", errors="replace") as f:
            for line in f:
                result = extract_time_log(line)
                if result is None:
                    continue
                ts, log_msg = result
                if not log_msg.strip():
                    continue
                if should_skip(log_msg):
                    continue
                file_entries.append((ts, log_msg))
        # Raw file is newest-first; reverse so entries are oldest-first
        file_entries.reverse()
        all_entries.extend(file_entries)

    out_lines = ["# Cleaned Logs — 2026-12-04 01:06 to 01:22 (Local / UTC+7)\n\n"]
    for ts, msg in all_entries:
        clean_msg = ANSI_RE.sub("", msg)
        out_lines.append(f"`{ts}`  {clean_msg}\n")

    with open(OUT_FILE, "w", encoding="utf-8") as f:
        f.writelines(out_lines)

    print(f"Written {len(all_entries)} entries ({len(out_lines)} lines) to {OUT_FILE}")

if __name__ == "__main__":
    main()

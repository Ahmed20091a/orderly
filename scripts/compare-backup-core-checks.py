#!/usr/bin/env python3
"""Strict per-table count and SHA-256 comparison for restore drills."""

import re
import sys


def load(path):
    rows = {}
    try:
        with open(path, encoding="utf-8", newline="") as handle:
            for line_number, raw in enumerate(handle, 1):
                # Strip physical line endings only; reject padded fields.
                line = raw.rstrip("\r\n")
                if not line:
                    continue
                fields = line.split("|")
                if len(fields) != 3:
                    raise ValueError(
                        f"{path}:{line_number}: malformed row; expected exactly table|count|sha256"
                    )
                table, count, digest = fields
                if "|" in table:
                    raise ValueError(
                        f"{path}:{line_number}: invalid table name delimiter"
                    )
                if not table or table != table.strip() or table in rows:
                    raise ValueError(
                        f"{path}:{line_number}: empty, padded, or duplicate table name"
                    )
                if not count.isascii() or not count.isdigit():
                    raise ValueError(
                        f"{path}:{line_number}: invalid row count; expected non-negative integer"
                    )
                if not re.fullmatch(r"[0-9a-f]{64}", digest):
                    raise ValueError(
                        f"{path}:{line_number}: invalid SHA-256; expected 64 lowercase hex characters"
                    )
                rows[table] = (count, digest)
    except UnicodeError as error:
        raise ValueError(f"{path}: input is not valid UTF-8: {error}") from None

    if not rows:
        raise ValueError(f"{path}: zero valid table rows found")
    return rows


def main():
    if len(sys.argv) != 3:
        print("Usage: compare-backup-core-checks.py EXPECTED ACTUAL", file=sys.stderr)
        return 2

    expected = load(sys.argv[1])
    actual = load(sys.argv[2])
    expected_names = set(expected)
    actual_names = set(actual)
    same_set = expected_names == actual_names

    print("TABLE | EXPECTED COUNT | ACTUAL COUNT | HASH PREFIX (FAIL ONLY) | RESULT")
    failed = not same_set
    for table in sorted(expected_names | actual_names):
        exp = expected.get(table)
        got = actual.get(table)
        exp_count, exp_hash = exp if exp else ("MISSING", "MISSING")
        got_count, got_hash = got if got else ("MISSING", "MISSING")
        passed = same_set and exp is not None and got is not None and exp == got
        result = "PASS" if passed else "FAIL"
        failed |= not passed
        hash_note = (
            f"expected={exp_hash[:12]} actual={got_hash[:12]}"
            if not passed and exp_hash != "MISSING" and got_hash != "MISSING"
            else ""
        )
        print(f"{table} | {exp_count} | {got_count} | {hash_note} | {result}")

    if not same_set:
        missing = sorted(expected_names - actual_names)
        extra = sorted(actual_names - expected_names)
        print(f"TABLE SET FAIL: missing={missing}; extra={extra}")
    return 1 if failed else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError) as error:
        print(f"COMPARE ERROR: {error}", file=sys.stderr)
        raise SystemExit(2)

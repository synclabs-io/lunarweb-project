import argparse
import hashlib
import json
from pathlib import Path
import struct
import uuid
import zlib


def decode_tree(data):
    root = []
    stack = [root]
    pos = 0
    while pos < len(data):
        code = data[pos]
        pos += 1
        op = code & 31
        if code & 32:
            stack.pop()
        if code & 64:
            group = []
            stack[-1].append(group)
            stack.append(group)
        value = None
        if 1 <= op <= 10:
            value = op - 1
        elif 11 <= op <= 17:
            size = {11: 1, 12: 1, 13: 2, 14: 2, 15: 4, 16: 4, 17: 8}[op]
            value = int.from_bytes(data[pos:pos + size], "little")
            if op in (12, 14, 16):
                value = -value
            pos += size
        elif op == 21:
            value = str(uuid.UUID(bytes_le=data[pos:pos + 16]))
            pos += 16
        elif 23 <= op <= 28:
            size = (1, 2, 8)[(op - 23) % 3]
            length = int.from_bytes(data[pos:pos + size], "little")
            pos += size
            length *= 2 if op < 26 else 1
            if pos + length > len(data):
                raise ValueError("truncated string")
            value = data[pos:pos + length]
            pos += length
            if op < 26:
                value = value.decode("utf-16le")
            elif all(32 <= c <= 127 for c in value):
                value = value.decode("ascii")
        elif op not in (0, 22):
            raise ValueError(f"unsupported DT opcode {op}")
        if value is not None:
            stack[-1].append(value)
    if len(stack) != 1:
        raise ValueError("unbalanced DT tree")
    return root


def walk(value):
    if isinstance(value, list):
        yield value
        for item in value:
            yield from walk(item)


def binary_parts(value):
    if isinstance(value, bytes):
        yield value
    elif isinstance(value, list):
        for item in value:
            yield from binary_parts(item)


def page(data, offset):
    chunks = []
    seen = set()
    total = None
    while offset != 0x7fffffff:
        if offset in seen or offset < 16 or offset + 31 > len(data):
            raise ValueError("invalid container page")
        seen.add(offset)
        header = data[offset:offset + 31]
        length, capacity, following = (int(x, 16) for x in header.split())
        total = length if total is None else total
        chunks.append(data[offset + 31:offset + 31 + min(capacity, total - sum(map(len, chunks)))])
        offset = following
    result = b"".join(chunks)
    if len(result) != total:
        raise ValueError("truncated container page")
    return result


def module_text(data):
    if not data.startswith(b'\xff\xff\xff\x7f'):
        return None
    table = page(data, 16)
    for i in range(0, len(table), 12):
        header_at, body_at, _ = struct.unpack_from("<III", table, i)
        header = page(data, header_at)
        name = header[20:].decode("utf-16le").rstrip("\x00")
        if name == "text":
            return page(data, body_at).decode("utf-8-sig")
    return None


def extract(source, destination):
    packed = source.read_bytes()
    if packed[:9] != b"1CIBDmpF3":
        raise ValueError("only DT3 is supported")
    tree = decode_tree(zlib.decompress(packed[9:], -15))
    folder = next(item for item in walk(tree) if item[:2] == ["Folder", "Config"])
    destination.mkdir(parents=True, exist_ok=True)
    manifest = {"dt_sha256": hashlib.sha256(packed).hexdigest(), "files": {}}
    for entry in walk(folder):
        if len(entry) < 10 or entry[0] != 1 or not isinstance(entry[1], str):
            continue
        name = entry[1]
        if Path(name).name != name or name in {".", ".."}:
            raise ValueError("invalid configuration filename")
        payload = b"".join(binary_parts(entry))
        if not payload:
            continue
        data = zlib.decompress(payload, -15)
        (destination / name).write_bytes(data)
        manifest["files"][name] = hashlib.sha256(data).hexdigest()
        text = module_text(data)
        if text is not None:
            (destination / (name + ".bsl")).write_text(text, encoding="utf-8")
    (destination / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Extracted {len(manifest['files'])} configuration files to {destination}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    extract(args.source, args.destination)

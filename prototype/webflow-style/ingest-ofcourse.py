"""Download Waterloo's public OfCourse projections and write a planner snapshot."""

import argparse
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from urllib.request import urlopen


SOURCE = "https://odyssey.uwaterloo.ca/ofcourse/app/"
SEASONS = {"1": "winter", "5": "spring", "9": "fall"}
CELL_VALUES = {"", "C", "O", "C/O", "?"}


def build_snapshot(raw):
    payload = json.loads(raw)
    if not isinstance(payload, list) or not payload:
        raise ValueError("OfCourse returned no course rows")
    rows = [json.loads(row) for row in payload]
    columns = sorted({key for row in rows for key in row} - {"subject_code", "catalog"})
    if not columns or any(not re.fullmatch(r"\d{3}[159]", key) for key in columns):
        raise ValueError("OfCourse returned unexpected term columns")
    terms = [f"{1900 + int(key[:-1])}-{SEASONS[key[-1]]}" for key in columns]

    courses = {}
    for row in rows:
        code = f"{row['subject_code']} {row['catalog']}"
        if not re.fullmatch(r"[A-Z]+ \d{1,4}[A-Z]*", code) or code in courses:
            raise ValueError(f"Invalid or duplicate course code: {code}")
        cells = []
        for column in columns:
            value = row.get(column)
            if value is not None:
                value = value.strip()
                if value not in CELL_VALUES:
                    raise ValueError(f"Unexpected offering code for {code} in {column}: {value!r}")
            cells.append(value)
        courses[code] = cells
    return terms, courses


def write_snapshot(path, metadata, courses):
    # One row per course keeps snapshot updates readable in Git.
    temporary = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as output:
            temporary = Path(output.name)
            output.write(json.dumps(metadata, indent=2)[:-2] + ',\n  "courses": {\n')
            output.write(",\n".join(f"    {json.dumps(code)}: {json.dumps(cells)}" for code, cells in sorted(courses.items())))
            output.write("\n  }\n}\n")
        temporary.chmod(0o644)
        temporary.replace(path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, help="Use a previously downloaded OfCourse public response")
    parser.add_argument("--as-of", type=date.fromisoformat, default=date.today(), help="Snapshot date (YYYY-MM-DD)")
    parser.add_argument("--output", type=Path, default=Path(__file__).with_name("ofcourse-offerings.json"))
    args = parser.parse_args()
    if args.input:
        raw = args.input.read_bytes()
    else:
        with urlopen(SOURCE + "data", timeout=30) as response:
            raw = response.read()
    terms, courses = build_snapshot(raw)
    write_snapshot(args.output, {
        "source": SOURCE,
        "retrieved": args.as_of.isoformat(),
        "sourceSha256": sha256(raw).hexdigest(),
        "terms": terms,
    }, courses)
    print(f"Wrote {len(courses)} courses across {len(terms)} terms to {args.output}")


if __name__ == "__main__":
    main()

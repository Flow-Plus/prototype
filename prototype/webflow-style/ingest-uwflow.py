"""Generate the planner's public catalog and aggregate ratings from pg_dump."""

import argparse
from collections import Counter, defaultdict
from datetime import date
import json
from pathlib import Path
import re
import subprocess
from tempfile import NamedTemporaryFile, TemporaryFile


TABLES = {
    "course": "id, code, name, description, prereqs, coreqs, antireqs, authoritative",
    "course_alias": "code, course_id",
    "course_prerequisite": "course_id, prerequisite_id, is_corequisite",
    "course_antirequisite": "course_id, antirequisite_id",
    "review": (
        "id, course_id, prof_id, liked, course_easy, course_useful, course_comment, "
        "prof_clear, prof_engaging, prof_comment, course_upvotes, prof_upvotes, "
        "legacy, created_at, updated_at"
    ),
}
COPY_HEADER = re.compile(r"COPY public\.(\w+) \((.+)\) FROM stdin;")
COPY_ESCAPE = re.compile(r"\\([0-7]{1,3}|x[0-9a-fA-F]{1,2}|.)")
CONTROL = {"b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t", "v": "\v"}
COURSE_CODE = re.compile(r"([a-z]+)(\d{1,4}[a-z]*)")


def unescape(match):
    token = match[1]
    if token.isdigit():
        return chr(int(token, 8))
    if len(token) > 1 and token.startswith("x"):
        return chr(int(token[1:], 16))
    return CONTROL.get(token, token)


def value(field):
    return None if field == r"\N" else COPY_ESCAPE.sub(unescape, field)


def course_code(field):
    match = COURSE_CODE.fullmatch(field)
    return f"{match[1].upper()} {match[2].upper()}" if match else None


def dump_rows(path):
    # Read only COPY data. No database or SQL execution is needed.
    command = ["pg_restore", "--data-only", "--schema=public", "--file=-"]
    command.extend(f"--table={name}" for name in TABLES)
    seen = set()
    table = None
    with TemporaryFile(mode="w+t", encoding="utf-8") as data:
        subprocess.run([*command, "--", str(path.resolve())], stdout=data, check=True)
        data.seek(0)
        for line in data:
            line = line.removesuffix("\n")
            if table is not None:
                if line == r"\.":
                    table = None
                    continue
                fields = line.split("\t")
                if len(fields) != width:
                    raise ValueError(f"Unexpected COPY row in {table}")
                yield table, fields
            elif header := COPY_HEADER.fullmatch(line):
                table, columns = header.groups()
                if table in seen or TABLES.get(table) != columns:
                    raise ValueError(f"Unexpected COPY columns for {table}")
                seen.add(table)
                width = len(columns.split(", "))
    if table is not None or seen != TABLES.keys():
        raise ValueError("The dump is missing expected COPY data")


def build_snapshot(path):
    by_id = {}
    courses = {}
    aliases = {}
    edges = defaultdict(lambda: defaultdict(set))
    counts = Counter()
    metrics = defaultdict(lambda: [Counter(), Counter(), Counter(), 0])
    for table, fields in dump_rows(path):
        counts[table] += 1
        if table == "course":
            course_id, raw_code, name, description, prereqs, coreqs, antireqs, _ = fields
            code = course_code(raw_code)
            if code:
                by_id[course_id] = code
                courses[code] = {"name": value(name), "description": value(description),
                                 "prereqs": value(prereqs), "coreqs": value(coreqs),
                                 "antireqs": value(antireqs)}
        elif table == "course_alias":
            alias = course_code(fields[0])
            if alias:
                aliases[alias] = fields[1]
        elif table == "course_prerequisite":
            edges[fields[0]]["coreqCodes" if fields[2] == "t" else "prereqCodes"].add(fields[1])
        elif table == "course_antirequisite":
            edges[fields[0]]["antireqCodes"].add(fields[1])
        elif fields[1] != r"\N":
            aggregates = metrics[fields[1]]
            for histogram, field in zip(aggregates[:3], fields[3:6]):
                if field != r"\N":
                    histogram[int(field)] += 1
            aggregates[3] += fields[6] != r"\N"

    if not courses:
        raise ValueError("The dump is missing planner course records")
    for course_id, relations in edges.items():
        if course_id in by_id:
            for kind, targets in relations.items():
                codes = sorted(by_id[target] for target in targets if target in by_id)
                if codes:
                    courses[by_id[course_id]][kind] = codes

    def average(histogram, scale=1):
        count = sum(histogram.values())
        return round(sum(score * n for score, n in histogram.items()) / (count * scale), 8) if count else None

    # Match materialized.course_rating. The output contains aggregate values only.
    ratings = {}
    for course_id, (liked, easy, useful, comments) in metrics.items():
        if course_id in by_id and (liked or easy or useful or comments):
            ratings[by_id[course_id]] = {
                "filled_count": sum(liked.values()), "comment_count": comments,
                "liked": average(liked), "easy": average(easy, 4), "useful": average(useful, 4),
            }
    return (
        courses, {alias: by_id[target] for alias, target in aliases.items() if target in by_id},
        ratings, counts,
    )


def write_snapshot(path, metadata, rows):
    # One row per course keeps snapshot updates readable in Git.
    temporary = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as output:
            temporary = Path(output.name)
            output.write(json.dumps(metadata, sort_keys=True)[:-1] + ',\n"courses": {\n')
            for index, (code, record) in enumerate(sorted(rows.items())):
                if index:
                    output.write(",\n")
                row = {field: field_value for field, field_value in record.items() if field_value is not None}
                output.write(f"  {json.dumps(code)}: {json.dumps(row, ensure_ascii=False)}")
            output.write("\n}}\n")
        temporary.chmod(0o644)
        temporary.replace(path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dump", type=Path)
    parser.add_argument("--as-of", required=True, type=date.fromisoformat, help="Date of the public export")
    parser.add_argument("--output-dir", type=Path, default=Path(__file__).parent)
    args = parser.parse_args()
    courses, aliases, ratings, counts = build_snapshot(args.dump)
    as_of = args.as_of.isoformat()
    write_snapshot(args.output_dir / "uwflow-courses.json", {"asOf": as_of, "sourceRows": counts, "aliases": aliases}, courses)
    rated_aliases = {alias: ratings[code] for alias, code in aliases.items() if code in ratings}
    write_snapshot(args.output_dir / "uwflow-ratings.json", {"asOf": as_of}, {**ratings, **rated_aliases})
    print(f"Imported {len(courses):,} courses, {len(aliases):,} aliases, and {len(ratings):,} course rating summaries.")


if __name__ == "__main__":
    main()

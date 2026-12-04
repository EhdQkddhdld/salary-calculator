"""Collect exact GitHub deployment files; upload and read back without deleting."""
import base64
import configparser
import datetime as dt
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen
from zipfile import ZipFile

PROJECTS = {
    "builder": ("EhdQkddhdld/my-builder", "4f5ecdbdc83f4bba1c2f5bf2f26a687c459dbd20607540a3bafd6c927c47e3dc"),
    "salary": ("EhdQkddhdld/salary-calculator", "450fdf41f448bc0e01737dd02593bb55d1f75911cde9301db365563473427d1f"),
}
TAG = {
    "builder": re.compile(r"(?:apk-)?v\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.]+)?"),
    "salary": re.compile(r"v\d+\.\d+\.\d+"),
}
VERSION = re.compile(r"\d+\.\d+(?:\.\d+)?")
SHA = re.compile(r"[0-9a-f]{40}")
BUILDER_WEB = ("docs/index.html", "docs/version.json")
PUBLIC_SOURCE = {
    "builder": ("README.md", "LICENSE", "src/", "android/", "tools/", "docs/index.html",
                "docs/version.json", "docs/artists/"),
    "salary": ("README.md", "LICENSE", "android/", "scripts/", "shared/", "web/"),
}
EXT = set(".bat .cjs .css .gradle .html .ico .java .js .json .kt .kts .md .mjs .png .properties .pro .sh .svg .toml .ts .tsx .txt .webmanifest .webp .xml .yaml .yml .py .example .gitignore".split())
SENSITIVE_PATH = re.compile(r"(^|/)(?:\.env(?:\.|$)|local\.properties$|(?:google-services|credentials|service-account|rclone)\.json$|(?:secrets?|private|backups?|exports?)(?:/|\.|$))", re.I)
SENSITIVE_TEXT = re.compile(rb"-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}\b|(?:^|\s)refresh_token\s*=\s*[^\s]+")
MAX_ASSET_SIZE = 200 * 1024 * 1024


def error(message):
    raise ValueError(message)


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def git(*args):
    return subprocess.check_output(["git", *args])


def checked_sha(value):
    if not isinstance(value, str) or not SHA.fullmatch(value):
        error("Invalid source commit")
    return value


def checked_tag(project, value):
    if not isinstance(value, str) or not TAG[project].fullmatch(value):
        error("Expected a published version tag")
    return value


def github(repo, endpoint):
    url = "https://api.github.com/repos/" + repo + "/" + endpoint
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    if token := os.getenv("GH_TOKEN"):
        headers["Authorization"] = "Bearer " + token
    # These fixed API endpoints have no normal cross-origin redirect.
    with urlopen(Request(url, headers=headers), timeout=45) as response:
        return json.load(response)


def event_target(project, event_name, payload, repo, event_sha):
    match event_name:
        case "push":
            if project != "builder" or payload.get("ref") != "refs/heads/main" or payload.get("deleted"):
                error("Not a My Builder main push")
            return ("web", checked_sha(payload.get("after")), None)
        case "release":
            if payload.get("action") != "published" or payload["release"].get("draft"):
                error("Not a published release")
            return ("release", checked_tag(project, payload["release"]["tag_name"]), None)
        case "workflow_dispatch":
            if os.environ.get("GITHUB_REF") != "refs/heads/main":
                error("Dispatch from main only")
            selected = ((payload.get("inputs") or {}).get("tag") or "").strip()
            if selected:
                return ("release", checked_tag(project, selected), None)
            if project == "builder":
                return ("web", checked_sha(event_sha), None)
            return ("release", checked_tag(project, github(repo, "releases/latest")["tag_name"]), None)
        case "workflow_run":
            run = payload["workflow_run"]
            if (payload.get("action") != "completed" or run.get("conclusion") != "success"
                    or (run.get("head_repository") or {}).get("full_name") != repo):
                error("Not a successful publisher run in this repository")
            if project == "builder":
                if run.get("path") != ".github/workflows/android.yml" or run.get("event") != "push":
                    error("Not a My Builder APK release run")
                tag = checked_tag(project, run.get("head_branch"))
                if not tag.startswith("apk-v"):
                    error("Not a My Builder APK tag")
                return ("release", tag, checked_sha(run.get("head_sha")))
            if (run.get("path") != ".github/workflows/build-android.yml" or run.get("head_branch") != "main"
                    or run.get("event") not in ("push", "workflow_dispatch")
                    or type(run.get("id")) is not int):
                error("Not a salary APK publisher run on main")
            artifacts = github(repo, f"actions/runs/{run['id']}/artifacts?per_page=100")["artifacts"]
            found = [(match.group(1), item["name"]) for item in artifacts
                     if not item.get("expired") and (match := re.fullmatch(
                         r"SalaryCalculator_(v\d+\.\d+\.\d+)_(?:release|fixed|fixed_upgrade)\.apk",
                         item["name"]))]
            if len(found) != 1:
                error("Expected one official signed APK artifact name from the publisher")
            return ("release", found[0][0], found[0][1])
        case _:
            error("Unsupported event")


def verify_source_files(zf):
    for member in zf.infolist():
        if member.is_dir() or Path(member.filename).suffix.lower() in (".png", ".webp", ".ico", ".jar"):
            continue
        if SENSITIVE_TEXT.search(zf.read(member)):
            error("Private signing or credential material pattern in source; archive not uploaded")


def archive_source(project, sha, output):
    paths = []
    pinned = PUBLIC_SOURCE[project]
    for row in git("ls-tree", "-rz", sha).split(b"\0"):
        if not row:
            continue
        meta, raw_path = row.split(b"\t", 1)
        path = raw_path.decode()
        if not any(path == allowed or (allowed.endswith("/") and path.startswith(allowed)) for allowed in pinned):
            continue
        if not meta.startswith((b"100644 blob ", b"100755 blob ")) or SENSITIVE_PATH.search(path):
            continue
        p = Path(path)
        if (p.suffix.lower() in EXT or p.name in ("LICENSE", "gradlew", ".gitignore", ".nojekyll")
                or path == "android/gradle/wrapper/gradle-wrapper.jar"):
            paths.append(path)
    if not paths:
        error("No allowlisted tracked source")
    with output.open("wb") as f:
        subprocess.run(["git", "--literal-pathspecs", "archive", "--format=zip", sha, "--", *paths],
                       stdout=f, check=True)
    with ZipFile(output) as zf:
        verify_source_files(zf)


def archive_builder_web(sha, out, date):
    version_bytes = git("show", sha + ":docs/version.json")
    version = json.loads(version_bytes)["web"]
    if not isinstance(version, str) or not VERSION.fullmatch(version):
        error("Invalid My Builder web version")
    path = out / f"MyBuilder_v{version}_{date}_{sha[:10]}.zip"
    # Use Git archive's commit timestamp so reruns yield identical bytes.
    output = git("archive", "--format=zip", sha, "--", *BUILDER_WEB)
    path.write_bytes(output)
    with ZipFile(io.BytesIO(output)) as zf:
        verify_source_files(zf)


def public_apk(project, tag, name):
    if project == "salary":
        return re.fullmatch(r"SalaryCalculator_" + re.escape(tag) + r"_(?:release|fixed|fixed_upgrade)\.apk", name)
    return re.fullmatch(r"(?:my-builder|mybuilder)[-_][vV]?\d+\.\d+(?:\.\d+)?(?:[-_]release)?\.apk",
                        name, re.I)


def get_apk(project, repo, tag, date, asset, out):
    name = asset["name"]
    url = f"https://github.com/{repo}/releases/download/{quote(tag, safe='')}/{quote(name, safe='')}"
    if asset.get("browser_download_url") != url or asset.get("state") != "uploaded":
        error("APK metadata does not point to the expected official release")
    expected_size = asset.get("size")
    if type(expected_size) is not int or not 0 < expected_size <= MAX_ASSET_SIZE:
        error("Unexpected APK size")
    # Public HTTPS download; no GH token is sent to the asset CDN.
    staged = out / ".download"
    with urlopen(Request(url), timeout=120) as response, staged.open("wb") as f:
        endpoint = urlsplit(response.geturl())
        if endpoint.scheme != "https" or endpoint.hostname not in (
                "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"):
            error("APK download did not stay on an official HTTPS asset host")
        shutil.copyfileobj(io.BytesIO(response.read(expected_size + 1)), f)
    actual_hash = digest(staged)
    expected_hash = asset.get("digest")
    if staged.stat().st_size != expected_size or (expected_hash and expected_hash != "sha256:" + actual_hash):
        error("APK size or published SHA-256 mismatch")
    with ZipFile(staged) as apk:
        if "AndroidManifest.xml" not in apk.namelist():
            error("Not an APK")
    staged.rename(out / f"{Path(name).stem}_{date}_{actual_hash[:12]}.apk")


def collect(project, repo, out):
    if out.exists():
        error("Collector requires a new isolated output directory")
    out.mkdir(mode=0o700)
    payload = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    kind, ref, provenance = event_target(project, os.environ["GITHUB_EVENT_NAME"],
                                         payload, repo, os.environ.get("GITHUB_SHA"))
    if kind == "web":
        date = git("show", "-s", "--format=%ct", ref).decode().strip()
        utc = dt.datetime.fromtimestamp(int(date), dt.timezone.utc).strftime("%Y%m%d")
        archive_builder_web(ref, out, utc)
    else:
        release = github(repo, "releases/tags/" + quote(ref, safe=""))
        if release.get("draft") or not release.get("published_at") or release.get("tag_name") != ref:
            error("No matching published release")
        date = dt.datetime.fromisoformat(release["published_at"]).astimezone(dt.timezone.utc).strftime("%Y%m%d")
        sha = checked_sha(github(repo, "commits/" + quote(ref, safe=""))["sha"])
        local_tag_sha = git("rev-parse", "--verify", f"refs/tags/{ref}^{{commit}}").decode().strip()
        if sha != local_tag_sha or (project == "builder" and provenance and provenance != sha):
            error("Published tag moved or disagrees with publisher")
        assets = [asset for asset in release["assets"] if public_apk(project, ref, asset["name"])]
        if project == "salary" and (not assets or (provenance and provenance not in {a["name"] for a in assets})):
            error("Expected official signed APK is not published")
        if project == "builder" and ref.startswith("apk-v") and not assets:
            error("Expected My Builder APK release asset")
        if project == "builder":
            archive_builder_web(sha, out, date)
        prefix = "MyBuilder" if project == "builder" else "SalaryCalculator"
        archive_source(project, sha, out / f"{prefix}_{ref}_source_{date}_{sha[:10]}.zip")
        for asset in assets:
            get_apk(project, repo, ref, date, asset, out)
    # Individual checksum files avoid changing an uploaded release manifest when a fixed APK arrives later.
    for path in sorted(out.iterdir()):
        value = digest(path)
        path.with_suffix(path.suffix + ".sha256").write_text(f"{value}  {path.name}\n", encoding="ascii")
        print(f"{path.name}: {path.stat().st_size} bytes, sha256 {value}", flush=True)


def sanitized_config(encoded, expected_root):
    try:
        raw = base64.b64decode("".join(encoded.split()), validate=True).decode()
        parsed = configparser.ConfigParser(interpolation=None)
        parsed.read_string(raw)
        remote = parsed["backup"]
        token = json.loads(remote["token"])
        root = remote["root_folder_id"]
        if (parsed.sections() != ["backup"] or parsed.defaults() or remote.get("type") != "drive"
                or not re.fullmatch(r"[A-Za-z0-9_-]{12,128}", root)
                or hashlib.sha256(root.encode()).hexdigest() != expected_root
                or not isinstance(token.get("refresh_token"), str) or not token["refresh_token"]
                or remote.get("scope", "drive") != "drive"
                or any(key not in {"type", "scope", "token", "client_id", "client_secret", "root_folder_id", "team_drive"}
                       for key in remote) or remote.get("team_drive", "")):
            raise ValueError()
        safe = {"type": "drive", "scope": "drive", "token": json.dumps(token, separators=(",", ":")),
                "root_folder_id": root}
        for key in ("client_id", "client_secret"):
            if value := remote.get(key):
                if not re.fullmatch(r"[A-Za-z0-9._-]+", value):
                    raise ValueError()
                safe[key] = value
        return "[backup]\n" + "".join(f"{key} = {value}\n" for key, value in safe.items())
    except (AttributeError, ValueError, KeyError, configparser.Error):
        error("RCLONE_CONF_BASE64 is invalid or is not scoped to this project's Drive folder")


def rclone_copy(src, dest, config, quiet=False):
    # Keep credentials out of logs even when the backend returns a verbose diagnostic.
    env = {key: val for key, val in os.environ.items()
           if not key.startswith(("RCLONE_", "GH_TOKEN", "GITHUB_TOKEN"))}
    for args in (("copy", "--immutable", "--checksum"),
                 ("check", "--one-way", "--download")):
        p = subprocess.run(["rclone", *args, str(src), dest, "--config", str(config)],
                           env=env, capture_output=quiet)
        if p.returncode:
            error(f"rclone {args[0]} failed (exit {p.returncode}); check file conflicts, OAuth and folder access")


def upload(expected_root, out):
    if not out.is_dir() or not any(out.iterdir()):
        error("Nothing collected; refusing an empty upload")
    encoded = os.environ.pop("RCLONE_CONF_BASE64", "")
    if not encoded:
        error("Add the RCLONE_CONF_BASE64 repository secret before live backup")
    config = sanitized_config(encoded, expected_root)
    with tempfile.TemporaryDirectory(prefix="drive-rclone-") as temp:
        path = Path(temp) / "rclone.conf"
        path.touch(mode=0o600)
        path.write_text(config)
        rclone_copy(out, "backup:", path, quiet=True)
    print("Google Drive transfer and downloaded-byte comparison passed.", flush=True)


def main(argv):
    project = os.environ["BACKUP_PROJECT"]
    repo, root = PROJECTS[project]
    if os.environ.get("GITHUB_REPOSITORY") != repo:
        error("Workflow is not running in the expected repository")
    out = (Path(os.environ["BACKUP_DIR"]) if "BACKUP_DIR" in os.environ
           else Path(os.environ["RUNNER_TEMP"]) / "gdrive-backup-dist")
    if argv == ["collect"]:
        collect(project, repo, out)
    elif argv == ["upload"]:
        upload(root, out)
    else:
        error("Expected collect or upload")


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except Exception as exc:
        if isinstance(exc, (ValueError, KeyError)):
            message = str(exc)
        else:
            message = type(exc).__name__
        sys.exit("Backup failed: " + message)

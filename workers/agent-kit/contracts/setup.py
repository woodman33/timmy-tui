"""Install pinned contract tools under this worker; needs npm, uv and a Java 17+ runtime."""
import hashlib
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tarfile
from tempfile import TemporaryDirectory
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
BIN = ROOT / ".bin"
OAS_HASHES = {
    "darwin_all": "0452671a98a290ab7c5e49b274fdc77b34c5cdb595b4305cfdb64ae011f7f1ee",
    "linux_amd64": "96365453163118e6503eb71742643d9ee67f91aedbaadd1a1ce9c6213e3b71c7",
    "linux_arm64": "8d4b8ddd467440885675db918e229ab8db330111c6428eb864e7eb766a7f4071",
}


def download(url, output, expected):
    with urlopen(url, timeout=120) as src, output.open("wb") as dst:
        shutil.copyfileobj(src, dst)
    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    if digest != expected:
        raise ValueError(f"Digest mismatch for {output.name}")


def main():
    java = shutil.which("java")
    if java is None:
        raise SystemExit("Java 17+ is required for WireMock and OpenAPI Generator.")
    subprocess.run([java, "-version"], check=True)
    subprocess.run(["npm", "ci", "--no-audit", "--no-fund", "--workspaces=false"], cwd=ROOT, check=True)
    subprocess.run(["uv", "sync", "--locked", "--python", "3.12"], cwd=ROOT, check=True)
    BIN.mkdir(exist_ok=True)
    arch = {"aarch64": "arm64", "x86_64": "amd64"}.get(platform.machine(), platform.machine())
    target = "darwin_all" if platform.system() == "Darwin" else f"{platform.system().lower()}_{arch}"
    if target not in OAS_HASHES:
        raise SystemExit(f"oasdiff is not pinned for {target}")
    with TemporaryDirectory(dir=BIN) as scratch:
        dest = Path(scratch)
        download("https://repo.maven.apache.org/maven2/org/wiremock/wiremock-standalone/3.13.2/wiremock-standalone-3.13.2.jar",
                 dest / "wiremock.jar", "d097b19bd483c5038479b13a5c71e9faf8f2f5106584f0c120a7770ab0bdb367")
        os.replace(dest / "wiremock.jar", BIN / "wiremock-3.13.2.jar")
        download(f"https://github.com/oasdiff/oasdiff/releases/download/v1.41.0/oasdiff_1.41.0_{target}.tar.gz",
                 dest / "oasdiff.tgz", OAS_HASHES[target])
        with tarfile.open(dest / "oasdiff.tgz") as archive:
            member = archive.getmember("oasdiff")
            if not member.isfile():
                raise ValueError("Expected oasdiff binary")
            with archive.extractfile(member) as src, (dest / "oasdiff").open("wb") as dst:
                shutil.copyfileobj(src, dst)
        (dest / "oasdiff").chmod(0o755)
        os.replace(dest / "oasdiff", BIN / "oasdiff")


if __name__ == "__main__":
    main()

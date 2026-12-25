"""Run each suite in its own process, merging line coverage of the shipped Python code."""
import hashlib
from pathlib import Path
import runpy
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parent
TOOLS = ROOT / ".test-tools"
WHEEL_SHA = "cac0fdca17b036af3881a9d2729a850b76553f3f716ccb0360ad4dbc06b3b843"
SUITES = ["check_pony.py", "check_models.py", "check_workspace.py", "check_local_admin.py",
          "app/workbench/test_clock_reply.py", "check_features.py"]


def run():
    if len(sys.argv) == 1:
        wheel = TOOLS / "coverage.whl"
        if hashlib.sha256(wheel.read_bytes()).hexdigest() != WHEEL_SHA:
            raise SystemExit("Bad coverage.py wheel checksum")
        with zipfile.ZipFile(wheel) as archive:
            archive.extractall(TOOLS / "lib")
    sys.path.insert(0, str(TOOLS / "lib"))
    import coverage
    if len(sys.argv) > 1:
        sys.argv.pop(0)
        sys.path.insert(0, str(Path(sys.argv[0]).resolve().parent))
        if Path(sys.argv[0]).name == "check_workspace.py" and "--disposable" not in sys.argv:
            # This parent only prepares a disposable workspace. Cover the child.
            runpy.run_path(sys.argv[0], run_name="__main__")
            return
        cov = coverage.Coverage(config_file=str(ROOT / ".coveragerc"),
                                data_file=str(TOOLS / ".coverage"), data_suffix=True)
        cov.start()
        try:
            runpy.run_path(sys.argv[0], run_name="__main__")
        finally:
            cov.stop()
            cov.save()
        return

    report = coverage.Coverage(data_file=str(TOOLS / ".coverage"))
    report.erase()
    for suite in SUITES:
        args = ["--require-video"] if suite == "check_features.py" else []
        subprocess.run([sys.executable, "-B", "-X", "utf8", __file__, suite, *args], check=True)
    report.combine(strict=True)
    report.save()
    report.json_report(outfile=str(TOOLS / "coverage.json"))
    total = report.report()
    if total < 30:
        raise SystemExit("Line coverage below 30%")


if __name__ == "__main__":
    run()

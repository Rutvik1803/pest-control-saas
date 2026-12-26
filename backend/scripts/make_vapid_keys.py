"""Makes the VAPID key pair for push notifications and writes it to a private file; the secret is never printed.

    cd backend && .venv/bin/python scripts/make_vapid_keys.py [--subject https://your-site.example]

Writes ~/vapid.env (permissions 600, outside the repository) with three lines:
    export VAPID_PUBLIC_KEY=...   (not secret: the browser is given it)
    export VAPID_PRIVATE_KEY=...  (SECRET: set it in the host's settings page, never in git or in chat)
    export VAPID_SUBJECT=...      (who is sending: an https:// address or a mailto: address)
Refuses to overwrite an existing file, so a working key pair is never replaced by accident. A new pair would make every device
that subscribed with the old one stop receiving notifications until it subscribes again.
"""
import os
import stat
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.vapid import new_key_pair, public_key_of  # noqa: E402

target = Path.home() / "vapid.env"
subject = "https://example.org"
if "--subject" in sys.argv:
    subject = sys.argv[sys.argv.index("--subject") + 1]
from app.vapid import subject_is_valid  # noqa: E402

if not subject_is_valid(subject):
    sys.exit("The subject must be a mailto: address or a bare https://host name with no path, e.g. https://example.org")
if target.exists():
    sys.exit(f"{target} already exists; not overwriting it. Delete it first only if you really want a new pair.")

public, private = new_key_pair()
assert public_key_of(private) == public
target.write_text(
    "# Push notification keys (VAPID) for the pest control app. Private: never commit, never paste into chat.\n"
    f"export VAPID_PUBLIC_KEY='{public}'\n"
    f"export VAPID_PRIVATE_KEY='{private}'\n"
    f"export VAPID_SUBJECT='{subject}'\n"
)
os.chmod(target, stat.S_IRUSR | stat.S_IWUSR)
print(f"Wrote {target} (permissions 600). The private key was not printed.")

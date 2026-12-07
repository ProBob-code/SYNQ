"""SYNQ client for your product's backend (Python 3.8+, standard library only).

Copy this file into your project (`synq init` does it for you).

    from synq_client import Synq, verify_webhook
    synq = Synq(os.environ["SYNQ_URL"], os.environ["SYNQ_INTEGRATION_TOKEN"])
    synq.upsert_person("u-42", name="Ada Lovelace", email="ada@example.com", manager="u-7")
    url = synq.sign_in_link("u-42")["url"]      # redirect the user's browser here

Docs: https://github.com/ProBob-code/SYNQ/blob/main/docs/integrate.md
"""
import hashlib
import hmac
import json
import time
import urllib.error
import urllib.parse
import urllib.request


class SynqError(Exception):
    def __init__(self, message, status=None, body=None):
        super().__init__(message)
        self.status = status
        self.body = body


class Synq:
    def __init__(self, url, token, timeout=15):
        if not url or not token:
            raise ValueError("Synq needs url and token (SYNQ_URL and SYNQ_INTEGRATION_TOKEN).")
        self.base = url.rstrip("/")
        self.token = token
        self.timeout = timeout

    def _call(self, method, path, body=None):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.base + path, data=data, method=method)
        req.add_header("Authorization", "Bearer " + self.token)
        if data is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                text = r.read().decode()
                return json.loads(text) if text else None
        except urllib.error.HTTPError as e:
            text = e.read().decode()
            try:
                parsed = json.loads(text)
            except ValueError:
                parsed = text
            msg = parsed.get("error") if isinstance(parsed, dict) else None
            raise SynqError(msg or "SYNQ answered %s" % e.code, e.code, parsed)

    @staticmethod
    def _q(s):
        return urllib.parse.quote(str(s), safe="")

    def status(self):
        return self._call("GET", "/api/v1/integration/status")

    def upsert_person(self, code, **fields):
        """Create or update one person. Fields: name, email, title, office, manager, roles, active, smartphone, payrollId."""
        return self._call("PUT", "/api/v1/integration/people/" + self._q(code), fields)

    def sync_people(self, people):
        """Create or update many people in order (managers first). Each item needs "code"."""
        return self._call("POST", "/api/v1/integration/people/sync", {"people": people})

    def get_person(self, code):
        return self._call("GET", "/api/v1/integration/people/" + self._q(code))

    def list_people(self):
        return self._call("GET", "/api/v1/integration/people")["people"]

    def deactivate_person(self, code):
        return self._call("DELETE", "/api/v1/integration/people/" + self._q(code))

    def sign_in_link(self, code, portal="employee", path=None):
        """One-time link (60 s) that signs the user in to SYNQ. Redirect their browser to ["url"]."""
        body = {"code": code, "portal": portal}
        if path:
            body["path"] = path
        return self._call("POST", "/api/v1/integration/sso", body)

    def presence(self):
        return self._call("GET", "/api/v1/integration/presence")

    def attendance(self, date_from, date_to, code=None):
        q = "from=%s&to=%s" % (self._q(date_from), self._q(date_to))
        if code:
            q += "&code=" + self._q(code)
        return self._call("GET", "/api/v1/integration/attendance?" + q)

    def events(self, after=0, limit=100):
        return self._call("GET", "/api/v1/integration/events?after=%d&limit=%d" % (after, limit))

    def test_webhook(self):
        return self._call("POST", "/api/v1/integration/webhooks/test")


def verify_webhook(raw_body, signature_header, secret, tolerance_sec=300):
    """Return the event dict if X-SYNQ-Signature is valid and fresh, else None. raw_body: str or bytes."""
    if isinstance(raw_body, bytes):
        raw_body = raw_body.decode()
    parts = dict(p.split("=", 1) for p in str(signature_header or "").split(",") if "=" in p)
    try:
        t = int(parts.get("t", ""))
    except ValueError:
        return None
    if "v1" not in parts or abs(time.time() - t) > tolerance_sec:
        return None
    want = hmac.new(secret.encode(), ("%d.%s" % (t, raw_body)).encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(want, parts["v1"]):
        return None
    try:
        return json.loads(raw_body)
    except ValueError:
        return None

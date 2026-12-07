#!/usr/bin/env python3
"""YouTube uploader for the video factory (YouTube Data API v3, OAuth desktop flow).

  yt-upload auth [--channel NAME]      one-time consent (prints URL, waits on localhost:8765)
  yt-upload whoami [--channel NAME]    show the authorised channel
  yt-upload upload VIDEO --title T     upload (PRIVATE unless --privacy is given)

Secrets live outside the repo: ~/.config/lab-social/{youtube_client_secret,youtube_token}.json
Additional channels use: ~/.config/lab-social/youtube_token_<channel>.json (e.g. --channel islamic)
"""
import argparse, json, os, sys
from pathlib import Path

_home_cfg = Path.home() / ".config" / "lab-social"
_dev_cfg = Path("/home/dev/.config/lab-social")
CFG = Path(os.environ["LAB_SOCIAL_CFG"]) if os.environ.get("LAB_SOCIAL_CFG") else (_home_cfg if _home_cfg.exists() else _dev_cfg)
SECRET = CFG / "youtube_client_secret.json"
TOKEN = CFG / "youtube_token.json"
SCOPES = ["https://www.googleapis.com/auth/youtube.upload",
          "https://www.googleapis.com/auth/youtube.readonly"]
PORT = 8765


def _resolve_token_file(channel: str | None = None) -> Path:
    alias = (channel or os.environ.get("LAB_YT_CHANNEL") or "").strip().lower()
    if not alias or alias in ("default", "main", "yaolok", "yaolokmayam"):
        return TOKEN
    safe = "".join(c for c in alias if c.isalnum() or c in ("-", "_"))
    return CFG / f"youtube_token_{safe}.json"


def _run_oauth_local_server(flow, port: int, success_message: str):
    """Run localhost OAuth callback server, ignoring spurious preconnect/favicon requests."""
    import wsgiref.simple_server
    import wsgiref.util

    captured = {"uri": None}

    class _ReusableServer(wsgiref.simple_server.WSGIServer):
        allow_reuse_address = True

    class _QuietHandler(wsgiref.simple_server.WSGIRequestHandler):
        def log_message(self, format, *args):
            pass

    def _app(environ, start_response):
        uri = wsgiref.util.request_uri(environ)
        if "code=" in uri or "error=" in uri:
            captured["uri"] = uri
            start_response("200 OK", [("Content-Type", "text/html; charset=utf-8")])
            body = f"<html><body style='font-family:sans-serif;padding:24px'><h2>{success_message}</h2></body></html>"
            return [body.encode("utf-8")]
        start_response("204 No Content", [])
        return [b""]

    httpd = wsgiref.simple_server.make_server(
        "127.0.0.1", port, _app, server_class=_ReusableServer, handler_class=_QuietHandler
    )
    try:
        flow.redirect_uri = f"http://localhost:{httpd.server_port}/"
        auth_url, _ = flow.authorization_url(access_type="offline", prompt="consent")
        print(f"OPEN THIS URL: {auth_url}", flush=True)
        while captured["uri"] is None:
            httpd.handle_request()
        auth_resp = captured["uri"].replace("http://", "https://", 1)
        flow.fetch_token(authorization_response=auth_resp)
    finally:
        httpd.server_close()
    return flow.credentials


def creds(interactive=False, channel: str | None = None):
    from google.auth.transport.requests import Request
    from google.oauth2.credentials import Credentials
    token_file = _resolve_token_file(channel)
    c = Credentials.from_authorized_user_file(str(token_file), SCOPES) if token_file.exists() else None
    if c and c.valid:
        return c
    if c and c.refresh_token:
        from google.auth.exceptions import RefreshError
        try:
            c.refresh(Request())
        except RefreshError:
            # app still in "Testing" => refresh tokens die after 7 days
            sys.exit(f"token expired or revoked ({token_file.name}): run `yt-upload auth` again")
    elif interactive:
        from google_auth_oauthlib.flow import InstalledAppFlow
        flow = InstalledAppFlow.from_client_secrets_file(str(SECRET), SCOPES)
        c = _run_oauth_local_server(flow, PORT, "เชื่อมต่อ YouTube สำเร็จ ปิดหน้านี้ได้เลย")
    else:
        ch_flag = f" --channel {channel}" if channel else ""
        sys.exit(f"not authorised yet ({token_file.name}): run `yt-upload auth{ch_flag}`")
    token_file.write_text(c.to_json()); token_file.chmod(0o600)
    return c


def service(channel: str | None = None):
    from googleapiclient.discovery import build
    return build("youtube", "v3", credentials=creds(channel=channel), cache_discovery=False)


def cmd_whoami(a):
    r = service(channel=getattr(a, "channel", None)).channels().list(part="snippet,statistics", mine=True).execute()
    for it in r.get("items", []):
        print(json.dumps({"id": it["id"], "title": it["snippet"]["title"],
                          "customUrl": it["snippet"].get("customUrl"),
                          "subscribers": it["statistics"].get("subscriberCount")}, ensure_ascii=False))
    if not r.get("items"):
        print("no channel on this account")


def cmd_upload(a):
    from googleapiclient.http import MediaFileUpload
    body = {"snippet": {"title": a.title[:100], "description": a.description,
                        "tags": [t for t in a.tags.split(",") if t], "categoryId": a.category,
                        "defaultLanguage": "th"},
            "status": {"privacyStatus": a.privacy, "selfDeclaredMadeForKids": False,
                       "containsSyntheticMedia": a.synthetic}}
    req = service(channel=getattr(a, "channel", None)).videos().insert(
        part="snippet,status", body=body,
        media_body=MediaFileUpload(a.video, chunksize=8 * 1024 * 1024, resumable=True),
    )
    resp = None
    while resp is None:
        st, resp = req.next_chunk()
        if st:
            print(f"uploaded {int(st.progress() * 100)}%", file=sys.stderr)
    print(json.dumps({"id": resp["id"], "url": f"https://youtu.be/{resp['id']}",
                      "privacy": a.privacy}, ensure_ascii=False))


def main():
    p = argparse.ArgumentParser(prog="yt-upload")
    sp = p.add_subparsers(dest="cmd", required=True)
    p_auth = sp.add_parser("auth")
    p_auth.add_argument("--channel", default="", help="channel alias (default or e.g. islamic)")
    p_auth.set_defaults(f=lambda a: (creds(True, channel=a.channel), print("ok: token saved")))
    p_who = sp.add_parser("whoami")
    p_who.add_argument("--channel", default="", help="channel alias (default or e.g. islamic)")
    p_who.set_defaults(f=cmd_whoami)
    u = sp.add_parser("upload"); u.set_defaults(f=cmd_upload)
    u.add_argument("video"); u.add_argument("--title", required=True)
    u.add_argument("--description", default=""); u.add_argument("--tags", default="")
    u.add_argument("--category", default="27", help="27 = Education")
    u.add_argument("--privacy", choices=["private", "unlisted", "public"], default="private")
    u.add_argument("--synthetic", action="store_true", help="declare AI-generated/altered realistic content")
    u.add_argument("--channel", default="", help="channel alias (default or e.g. islamic)")
    a = p.parse_args(); a.f(a)


if __name__ == "__main__":
    main()

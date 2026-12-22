"""Bounded HTTP retries, global request pacing; no credentials in errors."""
import time
import os
from datetime import datetime, timezone



class APIError(Exception):
    def __init__(self, message, status=None, *, http_status=None, api_code=None,
                 kind=None, endpoint=None, request_id=None):
        super().__init__(message)
        # Keep status for existing callers; diagnostics distinguish its origin.
        self.status = status
        self.http_status = http_status
        self.api_code = api_code
        self.kind = kind
        self.endpoint = endpoint
        self.request_id = request_id


def request_metadata(payload, path, http_status):
    """Whitelisted diagnostics only: never retain headers, params, or raw bodies."""
    import re
    request_id = payload.get('request_id') if isinstance(payload, dict) else None
    if not isinstance(request_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,100}', request_id):
        request_id = None
    code = payload.get('code') if isinstance(payload, dict) else None
    if not isinstance(code, (int, str)) or isinstance(code, bool):
        code = None
    if isinstance(code, str) and not re.fullmatch(r'[0-9]{1,6}', code):
        code = None
    return {'endpoint': path, 'http_status': http_status,
            'api_code': code, 'request_id': request_id}


def iso(value):
    if value is None or value == '':
        return None
    try:
        if isinstance(value, (int,float)) or str(value).isdigit():
            return datetime.fromtimestamp(float(value), timezone.utc).isoformat()
        return datetime.fromisoformat(str(value).replace('Z','+00:00')).astimezone(timezone.utc).isoformat()
    except (ValueError,OverflowError,OSError):
        return None


def number(value):
    if value is None or isinstance(value,bool):
        return None
    try:
        return int(value)
    except (ValueError,TypeError):
        return None


class BaseAdapter:
    def __init__(self, client, handle):
        from urllib.parse import unquote
        self.client, self.handle = client, unquote(handle).lstrip('@')

    def fetch_profile(self):
        raise NotImplementedError

    def iter_posts(self, profile, cursor=None):
        raise NotImplementedError

    def iter_comments(self, post, cursor=None):
        raise NotImplementedError

    def pages(self, path, params, parse, cursor=None, cursor_param='cursor'):
        seen = set()
        while True:
            if cursor is not None:
                params[cursor_param] = cursor
            payload = self.client.get(path, params)
            items, next_cursor = parse(payload)
            if next_cursor is not None and str(next_cursor) in seen:
                raise APIError('Pagination cursor repeated; incomplete result')
            yield items, next_cursor
            if next_cursor is None:
                break
            seen.add(str(next_cursor))
            cursor = next_cursor

"""Store private configuration in the current Windows user's DPAPI context."""
import base64
import ctypes
from ctypes import wintypes

class _Blob(ctypes.Structure):
    _fields_ = [('size', wintypes.DWORD), ('data', ctypes.c_void_p)]

def _crypt(data, protect):
    buf = ctypes.create_string_buffer(data)
    source = _Blob(len(data), ctypes.addressof(buf))
    out = _Blob()
    api = ctypes.WinDLL('crypt32', use_last_error=True)
    fn = api.CryptProtectData if protect else api.CryptUnprotectData
    if not fn(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(out)):
        raise OSError('无法使用当前 Windows 用户保护设置')
    try:
        return ctypes.string_at(out.data, out.size)
    finally:
        ctypes.memset(out.data, 0, out.size)
        ctypes.windll.kernel32.LocalFree(ctypes.c_void_p(out.data))

def seal(value):
    if not value:
        return ''
    return 'dpapi:' + base64.b64encode(_crypt(value.encode(), True)).decode('ascii')

def unseal(value):
    if not isinstance(value, str) or not value.startswith('dpapi:'):
        return value
    try:
        return _crypt(base64.b64decode(value[6:], validate=True), False).decode()
    except (OSError, ValueError, UnicodeError):
        return ''


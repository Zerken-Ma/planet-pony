"""Windows 文件夹选择器。使用资源管理器的地址栏、搜索和新建文件夹。"""
from __future__ import annotations

import ctypes as ct
import os
from pathlib import Path
import threading
import uuid

_ptr = ct.c_void_p
_u32 = ct.c_uint32
_CLSID_OPEN = "dc1c5a9c-e88a-4dde-a5a1-60f82a20aef7"
_IID_OPEN = "d57c7288-d4ad-4768-be02-9d969532d960"
_IID_ITEM = "43826d1e-e718-42ee-bc55-a1e261c37bfe"
_CANCEL = 0x800704C7
_FOLDERS = 0x20 | 0x40 | 0x800 | 0x8 | 0x02000000  # folders, file system, path exists, no chdir, no recent
_gate = threading.Lock()


def _guid(value):
    return ct.create_string_buffer(uuid.UUID(value).bytes_le,16)


def _checked(hr):
    if hr < 0:
        raise OSError(f"Windows 文件夹选择失败 ({hr & 0xffffffff:08X})")


def _call(obj, index, types=(), *args):
    # COM interfaces use stdcall. Keep pointer-width handles for 64-bit Windows.
    vtable = ct.cast(obj, ct.POINTER(ct.POINTER(_ptr))).contents
    method = ct.WINFUNCTYPE(ct.c_long, _ptr, *types)(vtable[index])
    return method(obj, *args)


def _owner():
    user = ct.WinDLL("user32")
    user.GetForegroundWindow.restype = _ptr
    hwnd = user.GetForegroundWindow()
    pid = _u32()
    if hwnd:
        user.GetWindowThreadProcessId(_ptr(hwnd),ct.byref(pid))
        if pid.value == os.getppid():
            return hwnd
    return None


def _dialog(kind, initial, show):
    ole = ct.WinDLL("ole32")
    _checked(ole.CoInitializeEx(None, 2 | 4))  # STA, disable OLE 1 DDE
    dialog = _ptr()
    try:
        _checked(ole.CoCreateInstance(_guid(_CLSID_OPEN), None, 1, _guid(_IID_OPEN), ct.byref(dialog)))
        options = _u32()
        _checked(_call(dialog, 10, (_ptr,), ct.byref(options)))
        _checked(_call(dialog, 9, (_u32,), options.value | _FOLDERS))
        output = kind == "output"
        _checked(_call(dialog, 17, (ct.c_wchar_p,), "选择成品导出文件夹" if output else "选择视频素材文件夹"))
        _checked(_call(dialog, 18, (ct.c_wchar_p,), "导出到这里" if output else "选择文件夹"))
        if initial:
            path = Path(initial).expanduser()
            if path.is_dir():
                item = _ptr()
                shell = ct.WinDLL("shell32")
                hr = shell.SHCreateItemFromParsingName(ct.c_wchar_p(str(path.absolute())), None,
                                                       _guid(_IID_ITEM), ct.byref(item))
                if hr >= 0:
                    try:
                        _call(dialog, 12, (_ptr,), item)  # SetFolder; invalid path uses the shell default
                    finally:
                        _call(item, 2)
        hr = show(dialog)
        if hr & 0xffffffff == _CANCEL:
            return None
        _checked(hr)
        item = _ptr()
        _checked(_call(dialog, 20, (_ptr,),ct.byref(item)))
        try:
            path = _ptr()
            _checked(_call(item, 5, (_u32, _ptr), 0x80058000, ct.byref(path)))  # SIGDN_FILESYSPATH
            try:
                return ct.wstring_at(path)
            finally:
                ole.CoTaskMemFree(path)
        finally:
            _call(item, 2)
    finally:
        if dialog:
            _call(dialog, 2)
        ole.CoUninitialize()


def _show(dialog):
    return _call(dialog, 3, (_ptr,), _owner())


def pick_folder(kind: str = "input", initial: str | None = None) -> str | None:
    """Use the request's STA thread. A cancelled selection preserves the previous destination."""
    if os.name != "nt":
        raise RuntimeError("请在 Windows 上选择文件夹。")
    if not _gate.acquire(blocking=False):
        raise RuntimeError("请先完成正在进行的文件夹选择。")
    try:
        return _dialog(kind, initial, _show)
    except OSError:
        raise RuntimeError("无法打开 Windows 文件夹选择器，请检查系统权限后重试。") from None
    finally:
        _gate.release()

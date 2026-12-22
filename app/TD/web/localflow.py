from pathlib import Path
from .autoflow import AutoFlowError, FLOW_LIMIT

def upload_paths(paths, root, extensions):
    if paths is None:
        return []
    if not isinstance(paths, list) or not 1 <= len(paths) <= FLOW_LIMIT:
        raise AutoFlowError('本地视频一次可选 1–20 个',400)
    valid = []
    for raw in paths:
        try:
            if not isinstance(raw, str) or not raw or len(raw)>32767 or raw.replace('/',chr(92)).startswith(chr(92)*2):
                raise ValueError
            p = Path(raw)
            target = p.resolve(strict=True)
            if (not p.is_absolute() or p.is_symlink() or (target.parent != root.resolve(strict=True) and
                    not (target.is_relative_to(root.resolve(strict=True)/'library') and target.parent.parent==root.resolve()/'library'))
                    or target.suffix.lower() not in extensions or not target.is_file()
                    or not target.stat().st_size):
                raise ValueError
        except (ValueError, OSError, RuntimeError):
            raise AutoFlowError('请重新导入本机视频，只支持当前工具上传目录里的有效视频。',400) from None
        valid.append(str(target))
    return valid


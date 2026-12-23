# 组件与来源

Mac 版采用 [python-build-standalone 的 CPython 3.13.18](https://github.com/astral-sh/python-build-standalone/releases/tag/20261215)，锁定文件位于源码 mac/deps.lock 或应用资源 Board/deps.lock。其余 Python 库与 Windows 同版本，各自使用对应平台的构建。

Windows 便携包中的第三方软件来自以下项目，下载地址及 SHA-256 见同目录的 `deps.lock`。运行时中保留了各上游包随附的许可证和说明。

| 项目 | 版本 | 上游 |
| --- | --- | --- |
| CPython Windows embeddable | 3.13.17 | [Python](https://www.python.org/downloads/release/python-31317/) |
| PyAV | 19.1.0 | [PyAV](https://github.com/PyAV-Org/PyAV) |
| NumPy | 2.5.5 | [NumPy](https://github.com/numpy/numpy) |
| Pillow | 13.0.0 | [Pillow](https://github.com/python-pillow/Pillow) |
| imageio-ffmpeg | 0.8.2 | [imageio-ffmpeg](https://github.com/imageio/imageio-ffmpeg) |

FFmpeg 可执行程序由 imageio-ffmpeg 分发，PyAV 另附独立的媒体动态库。参阅 [FFmpeg 项目](https://ffmpeg.org/)、[PyAV 构建项目](https://github.com/PyAV-Org/pyav-ffmpeg) 及 [imageio-ffmpeg 构建脚本](https://github.com/imageio/imageio-ffmpeg/tree/main/tools)。在便携版目录中运行 `runtime\imageio_ffmpeg\binaries\ffmpeg-win-x86_64-v9.0.2.exe -L` 查看该二进制文件的授权信息。运行时内的 `LICENSE.txt` 和各组件的 `.dist-info/licenses` 存放上游随附说明。

Codex CLI 为用户自行配置的可选工具。帧记为独立项目，未附带 Codex、登录凭据、使用额度或任何用户的项目数据。

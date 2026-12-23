"""Start the loopback-only board. The console window owns the server lifetime."""
import http.client
import json
import threading
import webbrowser
from review import Handler, Server, DATA


def main():
    port = 17337
    url = f'http://127.0.0.1:{port}/'
    try:
        server = Server(('127.0.0.1', port), Handler)
    except OSError as exc:
        client = http.client.HTTPConnection('127.0.0.1', port, timeout=2)
        try:
            client.request('GET', '/ping')
            if json.loads(client.getresponse().read(1024)).get('app') != 'frame-board-portable-1':
                raise exc
        except Exception:
            raise SystemExit('本机 17337 端口不可用，请关闭占用端口的程序后再试。') from None
        finally:
            client.close()
        webbrowser.open(url)
        return
    print('帧记  |  FrameBoard    ', url)
    print('如果没有自动打开，请复制上方网址到 Edge 或 Chrome。')
    print('资料保存在', DATA.parent)
    print('审片时请保留本窗口。退出请按 Ctrl+C。')
    threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()
    with server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()

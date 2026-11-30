#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AgentVault 封面生成器。

两种模式：
  procedural  程序化封面（默认）——纯 Pillow 绘制书籍风格封面，离线、零模型依赖。
  dreamlite   调用字节开源 DreamLite 的官方 infer.py 生成封面（需用户自备环境与权重）。

命令行：
  python cover_gen.py procedural --title "标题" --kind artifact --date 2026-11-29 --out C:/path/cover.png
  python cover_gen.py dreamlite --prompt "..." --dreamlite-dir C:/DreamLite \
      --python "python" --model-id models/DreamLite-mobile --infer infer_mobile.py \
      --device cuda --steps 4 --out C:/path/cover.png

DreamLite 说明：
  官方 infer.py 没有输出路径参数，生成结果保存为 "<prompt 空格转下划线>.png" 到当前工作目录。
  本脚本在独立临时目录运行官方脚本，再把生成的 PNG 移动到 --out。
  官方仓库：https://github.com/ByteVisionLab/DreamLite  （代码 Apache-2.0，权重 CC BY-NC 4.0，非商用研究用途）
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H = 420, 600  # 书籍封面比例

PALETTES = [
    ("#1b3a5c", "#2e6b8f", "#e8f1f7"),
    ("#3d2b56", "#6b4b8f", "#f3eaf8"),
    ("#1f4d3d", "#3f8f6b", "#e6f5ed"),
    ("#5c2b2b", "#9c5b4b", "#f9ece6"),
    ("#4a3b12", "#8f7a2e", "#f7f1d9"),
    ("#2b2f5c", "#4b55a0", "#e8eafb"),
]


def hex2rgb(s):
    s = s.lstrip('#')
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


def pick_font(size, bold=False):
    candidates = []
    if sys.platform == 'win32':
        windir = os.environ.get('WINDIR', 'C:/Windows')
        candidates = [
            f'{windir}/Fonts/msyhbd.ttc' if bold else f'{windir}/Fonts/msyh.ttc',
            f'{windir}/Fonts/simhei.ttf',
            f'{windir}/Fonts/Dengb.ttf' if bold else f'{windir}/Fonts/Deng.ttf',
        ]
    elif sys.platform == 'darwin':
        candidates = ['/System/Library/Fonts/PingFang.ttc', '/System/Library/Fonts/STHeiti Medium.ttc']
    else:
        candidates = ['/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc' if bold
                      else '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
                      '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf']
    for c in candidates:
        if os.path.exists(c):
            try:
                return ImageFont.truetype(c, size)
            except Exception:
                pass
    return ImageFont.load_default()


def wrap_text(draw, text, font, max_width):
    lines, current = [], ''
    for ch in text:
        trial = current + ch
        if draw.textlength(trial, font=font) > max_width and current:
            lines.append(current)
            current = ch
        else:
            current = trial
    if current:
        lines.append(current)
    return lines


def procedural(args):
    title = args.title or '未命名'
    date = args.date or ''
    kind = args.kind or 'artifact'
    h = hashlib.sha1(title.encode('utf-8')).hexdigest()
    c0, c1, fg = PALETTES[int(h[:2], 16) % len(PALETTES)]

    img = Image.new('RGB', (W, H), hex2rgb(c0))
    d = ImageDraw.Draw(img)

    # 背景渐变 + 几何装饰
    r0, g0, b0 = hex2rgb(c0)
    r1, g1, b1 = hex2rgb(c1)
    for y in range(H):
        t = y / H
        d.line([(0, y), (W, y)], fill=(int(r0 + (r1 - r0) * t),
                                       int(g0 + (g1 - g0) * t),
                                       int(b0 + (b1 - b0) * t)))
    deco = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    dd = ImageDraw.Draw(deco)
    for i in range(6):
        cx = 60 + (i * 73 + int(h[2:4], 16)) % (W - 40)
        cy = 90 + (i * 97 + int(h[4:6], 16)) % (H - 120)
        rad = 45 + (i * 23) % 80
        dd.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], outline=(255, 255, 255, 26), width=2)
    img = Image.alpha_composite(img.convert('RGBA'), deco).convert('RGB')
    d = ImageDraw.Draw(img)

    fgc = hex2rgb(fg)
    # 顶部类别徽标
    badge = '产 物' if kind == 'artifact' else '记 忆'
    badge_font = pick_font(20, bold=True)
    bw = int(d.textlength(badge, font=badge_font)) + 36
    d.rounded_rectangle([28, 28, 28 + bw, 70], radius=12, fill=(*fgc,))
    d.text((46, 40), badge, font=badge_font, fill=hex2rgb(c0))

    # 书脊装饰线
    d.rectangle([28, 96, 32, H - 40], fill=(*fgc,))

    # 标题（自动换行，最多 6 行）
    title_font = pick_font(38, bold=True)
    lines = wrap_text(d, title, title_font, W - 84)[:6]
    y = 150
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    for i, ln in enumerate(lines):
        sd.text((50 + 2, y + i * 52 + 2), ln, font=title_font, fill=(0, 0, 0, 90))
    shadow = shadow.filter(ImageFilter.GaussianBlur(3))
    img = Image.alpha_composite(img.convert('RGBA'), shadow).convert('RGB')
    d = ImageDraw.Draw(img)
    for i, ln in enumerate(lines):
        d.text((50, y + i * 52), ln, font=title_font, fill=fgc)

    # 底部细线与日期
    line_y = H - 92
    d.line([(50, line_y), (W - 40, line_y)], fill=(*fgc,), width=2)
    if date:
        d.text((50, line_y + 16), str(date), font=pick_font(20), fill=fgc)
    d.text((50, H - 50), 'AgentVault · 资料库', font=pick_font(16), fill=fgc)

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    img.save(args.out, 'PNG')
    print(json.dumps({'ok': True, 'mode': 'procedural', 'out': args.out}))


def dreamlite(args):
    repo = args.dreamlite_dir
    if not repo or not os.path.isdir(repo):
        raise RuntimeError('DreamLite 目录不存在，请先在设置里配置正确的仓库路径')

    prompt = args.prompt or 'a book cover, elegant, minimalist'
    # 官方脚本把 prompt 的空格替换为下划线作为文件名，用无空格 token 便于定位产物
    safe_tokens = re.sub(r'[^\w\u4e00-\u9fff\-]', '', prompt.replace(' ', '_'))[:60] or 'cover'
    infer = args.infer or ('infer_mobile.py' if 'mobile' in (args.model_id or '') else 'infer.py')
    infer_path = os.path.join(repo, infer)
    if not os.path.exists(infer_path):
        raise RuntimeError(f'找不到官方推理脚本：{infer_path}')

    py = args.python or sys.executable
    workdir = tempfile.mkdtemp(prefix='av-dreamlite-')
    try:
        cmd = [py, infer_path,
               '--prompt', safe_tokens,
               '--model_id', args.model_id or 'models/DreamLite-mobile',
               '--device', args.device or 'cpu',
               '--num_inference_steps', str(args.steps or 4)]
        if args.width:
            cmd += ['--width', str(args.width)]
        if args.height:
            cmd += ['--height', str(args.height)]
        env = os.environ.copy()
        env['PYTHONIOENCODING'] = 'utf-8'
        proc = subprocess.run(cmd, cwd=repo, env=env, capture_output=True, text=True, timeout=args.timeout or 900)
        if proc.returncode != 0:
            raise RuntimeError('DreamLite 推理失败：' + (proc.stderr[-1500:] or proc.stdout[-1500:]))

        # 优先在仓库目录找官方脚本产物，其次在临时目录
        candidates = []
        for base in (repo, workdir):
            candidates.append(os.path.join(base, safe_tokens + '.png'))
        found = next((p for p in candidates if os.path.exists(p)), None)
        if not found:
            pngs = []
            for base in (repo, workdir):
                for name in os.listdir(base):
                    if name.lower().endswith('.png'):
                        p = os.path.join(base, name)
                        pngs.append((os.path.getmtime(p), p))
            if pngs:
                found = max(pngs)[1]
        if not found:
            raise RuntimeError('DreamLite 未生成图片：' + (proc.stdout[-800:] or '无输出'))

        os.makedirs(os.path.dirname(args.out), exist_ok=True)
        shutil.move(found, args.out)
        print(json.dumps({'ok': True, 'mode': 'dreamlite', 'out': args.out}))
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='mode', required=True)

    p = sub.add_parser('procedural')
    p.add_argument('--title', default='')
    p.add_argument('--kind', default='artifact')
    p.add_argument('--date', default='')
    p.add_argument('--out', required=True)
    p.set_defaults(func=procedural)

    d = sub.add_parser('dreamlite')
    d.add_argument('--prompt', default='')
    d.add_argument('--dreamlite-dir', default='')
    d.add_argument('--python', default='python')
    d.add_argument('--model-id', default='models/DreamLite-mobile')
    d.add_argument('--infer', default='')
    d.add_argument('--device', default='cpu')
    d.add_argument('--steps', type=int, default=4)
    d.add_argument('--width', type=int, default=0)
    d.add_argument('--height', type=int, default=0)
    d.add_argument('--timeout', type=int, default=900)
    d.add_argument('--out', required=True)
    d.set_defaults(func=dreamlite)

    args = ap.parse_args()
    try:
        args.func(args)
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False))
        sys.exit(1)


if __name__ == '__main__':
    main()

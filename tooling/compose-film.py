#!/usr/bin/env python3
"""Monta o vídeo comercial a partir da gravação bruta do Playwright.

Entrada: a gravação (.webm) e o arquivo de cenas (JSON) que o teste escreve com
início, fim e legenda de cada cena, em segundos desde o início da gravação.
Saída: MP4 só com as cenas marcadas, cada uma com legenda e transição curta,
seguido de uma tela final com a marca e o contato.

Uso: compose-film.py <gravacao.webm> <cenas.json> <saida.mp4> [--banner arquivo] [--contato "linha"]
"""
import argparse, json, pathlib, shutil, subprocess, sys, tempfile, textwrap

FONTS = [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
]
W, H, FPS = 1440, 900, 25


def font():
    for f in FONTS:
        if pathlib.Path(f).exists():
            return f
    sys.exit('Nenhuma fonte DejaVu/Liberation encontrada para as legendas.')


def run(cmd):
    subprocess.run(cmd, check=True)


def esc(path):
    # drawtext lê caminhos com ':' e '\' escapados
    return str(path).replace('\\', '\\\\').replace(':', '\\:')


def scene(src, s, i, tmp, f):
    start, end = float(s['start']), float(s['end'])
    dur = max(0.8, end - start)
    caption = tmp / f'cap{i}.txt'
    caption.write_text(textwrap.fill(s['caption'], width=74), encoding='utf-8')
    fade = min(0.35, dur / 4)
    vf = (
        f'scale={W}:{H-100}:force_original_aspect_ratio=decrease:force_divisible_by=2,'
        f'pad={W}:{H}:(ow-iw)/2:0:color=0x0b1a3d,fps={FPS},'
        f"drawtext=fontfile={esc(f)}:textfile={esc(caption)}:fontsize=30:fontcolor=white:line_spacing=5:"
        f'x=(w-text_w)/2:y=h-100+(100-text_h)/2,'
        f'fade=t=in:st=0:d={fade},fade=t=out:st={dur - fade:.3f}:d={fade}'
    )
    out = tmp / f'scene{i:02d}.mp4'
    run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-ss', f'{start:.3f}', '-t', f'{dur:.3f}',
         '-i', str(src), '-vf', vf, '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20',
         '-pix_fmt', 'yuv420p', str(out)])
    return out


def end_card(tmp, f, banner, lines, seconds=4.5):
    out = tmp / 'end.mp4'
    texts = []
    for n, line in enumerate(lines):
        t = tmp / f'end{n}.txt'
        t.write_text(line, encoding='utf-8')
        size = 40 if n == 0 else 30
        y = 700 + n * 58
        texts.append(f"drawtext=fontfile={esc(f)}:textfile={esc(t)}:fontsize={size}:fontcolor=white:x=(w-text_w)/2:y={y}")
    graph = ['[0:v]format=yuv420p[bg]']
    if banner and pathlib.Path(banner).exists():
        graph.append(f'[1:v]scale={W}:-1[ban]')
        graph.append('[bg][ban]overlay=0:110[base]')
    else:
        graph.append('[bg]null[base]')
    graph.append('[base]' + ','.join(texts + [f'fade=t=in:st=0:d=0.4']) + '[v]')
    cmd = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi',
           '-i', f'color=c=0x08163a:s={W}x{H}:r={FPS}:d={seconds}']
    if banner and pathlib.Path(banner).exists():
        cmd += ['-loop', '1', '-t', str(seconds), '-i', str(banner)]
    cmd += ['-filter_complex', ';'.join(graph), '-map', '[v]', '-t', str(seconds), '-an',
            '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', str(out)]
    run(cmd)
    return out


def main():
    a = argparse.ArgumentParser()
    a.add_argument('video'); a.add_argument('scenes'); a.add_argument('output')
    a.add_argument('--banner'); a.add_argument('--contato', action='append', default=[])
    o = a.parse_args()
    if not shutil.which('ffmpeg'):
        sys.exit('ffmpeg não encontrado.')
    scenes = json.loads(pathlib.Path(o.scenes).read_text(encoding='utf-8'))
    assert scenes, 'Nenhuma cena marcada.'
    for s in scenes:
        assert float(s['end']) > float(s['start']) >= 0, s
        assert s['caption'].strip(), s
    assert all(float(a['end']) <= float(b['start']) for a, b in zip(scenes, scenes[1:])), 'Cenas sobrepostas.'
    f = font()
    with tempfile.TemporaryDirectory() as d:
        tmp = pathlib.Path(d)
        parts = [scene(o.video, s, i, tmp, f) for i, s in enumerate(scenes)]
        lines = o.contato or ['ArtiSys Frota & Manutenção']
        parts.append(end_card(tmp, f, o.banner, lines))
        lst = tmp / 'list.txt'
        lst.write_text(''.join(f"file '{p}'\n" for p in parts), encoding='utf-8')
        run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', str(lst),
             '-c:v', 'libx264', '-preset', 'fast', '-crf', '21', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', o.output])
    print('Vídeo montado:', o.output, f'({len(scenes)} cenas + tela final)')


if __name__ == '__main__':
    main()

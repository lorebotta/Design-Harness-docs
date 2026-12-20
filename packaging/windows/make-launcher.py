"""Build the portable Windows window launcher using the exact reviewed monogram; no account or registry."""
import argparse,pathlib,subprocess
from PIL import Image
a=argparse.ArgumentParser();a.add_argument('--mark',required=True,type=pathlib.Path);a.add_argument('--out',required=True,type=pathlib.Path)
a.add_argument('--windres',default='x86_64-w64-mingw32-windres');a.add_argument('--cc',default='x86_64-w64-mingw32-gcc');a.add_argument('--objdump',default='objdump')
o=a.parse_args();d=o.out.resolve();d.mkdir(mode=0o700,parents=True,exist_ok=False)
# Render only the selected project's vector, not an external file or page.
s=o.mark.read_text();assert len(s)<4096 and '<path ' in s and 'viewBox="0 0 64 64"' in s and 'href=' not in s and 'url(' not in s and '<image' not in s
import pymupdf
with pymupdf.open(stream=s.encode(),filetype='svg') as svg:
    rgba=svg[0].get_pixmap(matrix=pymupdf.Matrix(16,16),alpha=True)
    # MuPDF samples may be premultiplied; use the alpha channel as the geometry,
    # applying the exact flat color defined in the first-party master.
    mask=Image.frombytes("RGBA",(rgba.width,rgba.height),rgba.samples).getchannel("A")
import re
ink=re.search(r'<path[^>]+fill="(#[0-9A-Fa-f]{6})"',s).group(1)
canvas=Image.new("RGBA",(256,256),"#f6f4ee")
canvas.paste(Image.new("RGBA",(208,208),ink),(24,24),mask.resize((208,208),Image.Resampling.LANCZOS))
sizes=[16,20,24,32,40,48,64,96,128,256];ic=d/'design-harness.ico';canvas.save(ic,format='ICO',sizes=[(n,n) for n in sizes])
with Image.open(ic) as r:
 assert r.ico.sizes()=={(n,n) for n in sizes}
 for n in sizes:
  colors=r.ico.getimage((n,n)).convert('RGB');assert max(max(c)-min(c) for _,c in colors.getcolors(n*n))>=25
(d/'design-harness.rc').write_text('1 ICON "design-harness.ico"\n')
subprocess.run([o.windres,'--preprocessor',o.cc,'--preprocessor-arg=-E','--preprocessor-arg=-xc','--preprocessor-arg=-DRC_INVOKED','design-harness.rc','design-harness.res.o'],cwd=d,check=True)
exe=d/'Design Harness.exe';subprocess.run([o.cc,'-Os','-Wall','-Wextra','-Werror','-municode','-mwindows','-Wl,--no-insert-timestamp','-s',str(pathlib.Path(__file__).with_name('launch.c').resolve()),'design-harness.res.o','-o',str(exe)],cwd=d,check=True)
info=subprocess.check_output([o.objdump,'-p',str(exe)],text=True)
assert '(Windows GUI)' in info and 'The .rsrc Resource Directory section:' in info
print('Verified PE32+ GUI, embedded icon resource,', len(sizes),'ICO sizes; not inspected in Explorer or at Windows DPI.')

"""Self-contained, offline Word and Excel output. No executable content or remote embeds."""
import io,re,zipfile,hashlib,base64,math,subprocess,threading
from pathlib import Path
from xml.sax.saxutils import escape
from xml.etree import ElementTree as ET
from urllib.parse import urlsplit
W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
R='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
S='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
_IMAGES=threading.BoundedSemaphore(2)
_MIB=1024*1024

def _image_size(raw,mime):
    if mime=='image/png':
        if raw.startswith(b'\x89PNG\r\n\x1a\n\0\0\0\rIHDR') and raw.endswith(b'IEND\xaeB\x60\x82') and b'acTL' not in raw:
            return int.from_bytes(raw[16:20],'big'),int.from_bytes(raw[20:24],'big')
    elif mime=='image/jpeg' and raw.startswith(b'\xff\xd8') and raw.endswith(b'\xff\xd9'):
        pos=2
        while pos+9<len(raw) and raw[pos]==255:
            if raw[pos+1]==255:
                pos+=1
                continue
            length=int.from_bytes(raw[pos+2:pos+4],'big')
            if length<2 or pos+2+length>len(raw) or raw[pos+1]==218:break
            if raw[pos+1] in (192,193,194) and length>=8:
                return int.from_bytes(raw[pos+7:pos+9],'big'),int.from_bytes(raw[pos+5:pos+7],'big')
            pos+=2+length
    raise ValueError('图片格式或内容异常，请重新选择静态 JPEG、PNG 图片。')

def image_inputs(values):
    if not isinstance(values,list) or len(values)>3:raise ValueError('每次最多发送 3 张图片。')
    result=[];total=0
    for value in values:
        if not isinstance(value,str) or len(value)>2800000:raise ValueError('单张图片请压缩至 2 MiB 以内。')
        header,sep,data=value.partition(',')
        if header not in ('data:image/jpeg;base64','data:image/png;base64') or not sep:
            raise ValueError('仅支持本机 JPEG、PNG 图片。')
        try:raw=base64.b64decode(data,validate=True)
        except ValueError:raise ValueError('图片内容不完整，请重新选择。') from None
        total+=len(raw)
        if len(raw)>2*_MIB or total>4*_MIB:raise ValueError('每张图片最多 2 MiB，合计最多 4 MiB。')
        mime=header[5:-7]
        w,h=_image_size(raw,mime)
        if not (1<=w<=2560 and 1<=h<=2560):raise ValueError('请将图片最长边缩小至 2560 像素以内。')
        result.append((mime,raw))
    return result

def clean_images(images):
    # Pipe a single decoded frame through a fixed local decoder. No paths, EXIF, trailers or original bytes go to the gateway.
    if not images:return []
    if not _IMAGES.acquire(False):raise ValueError('本机正在处理图片，请稍后再试。')
    try:
        exe=Path(__file__).resolve().parent.parent/'TD'/'runtime'/'ffmpeg'/'ffmpeg.exe'
        media=[]
        for mime,raw in images:
            fmt='png_pipe' if mime=='image/png' else 'jpeg_pipe'
            data=subprocess.run([str(exe),'-v','error','-nostdin','-xerror','-protocol_whitelist','pipe',
                '-threads','1','-max_pixels','6553600','-f',fmt,'-i','pipe:0','-an','-sn','-dn','-map_metadata','-1',
                '-frames:v','1','-threads','1','-flags:v','+bitexact','-pix_fmt','yuvj444p','-q:v','3',
                '-c:v','mjpeg','-f','image2pipe','pipe:1'],input=raw,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                timeout=8,check=True,creationflags=subprocess.CREATE_NO_WINDOW).stdout
            if not data or len(data)>4*_MIB:raise ValueError('请先裁剪到要识别的区域再发送。')
            media.append(('image/jpeg',data))
        return media
    except (OSError,subprocess.SubprocessError):
        raise ValueError('本机未能解码图片，请重选 JPEG 或 PNG 图片。') from None
    finally:_IMAGES.release()

def user_table(columns,rows):
    if (not isinstance(columns,list) or not 1<=len(columns)<=24 or
        not all(isinstance(x,str) and x.strip() and len(x)<=120 and plain(x)==x for x in columns)):
        raise ValueError('请提供 1 至 24 列表头，每列名称最多 120 字。')
    if not isinstance(rows,list) or not 1<=len(rows)<=500:raise ValueError('请提供 1 至 500 行明细，过长时请分批制表。')
    total=sum(map(len,columns))
    for row in rows:
        if not isinstance(row,list) or len(row)!=len(columns):raise ValueError('表格列数与表头不一致，请核对原文。')
        for val in row:
            if not (val is None or type(val) in (int,float) and abs(val)<10**15 and math.isfinite(val)
                    or isinstance(val,str) and len(val)<=2000 and plain(val)==val):
                raise ValueError('单元格格式无效，请将编号按文本填写，每格最多 2000 字。')
            total+=len(str(val))
            if total>100000:raise ValueError('表格超过 10 万字，请分批制表。')
    return dict(name='整理明细',columns=columns,rows=rows)

def plain(x):
    return re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]','',str(x if x is not None else '—'))[:12000]
def esc(x):return escape(plain(x),{'"':'&quot;'})
def link(x):
    if not isinstance(x,str) or not x.startswith('https://') or len(x)>1800:return False
    try:
        u=urlsplit(x)
        return u.hostname in {'x.com','www.tiktok.com','www.youtube.com','www.instagram.com','kworb.net','trends24.in',
          'superkreator.ai','www.gettktrends.com','sourcevine.io','slashloop.dev','news.google.com','www.bing.com','trends.google.com',
          'docs.tikhub.io','api.open-meteo.com'} and not u.username and not u.password and not u.port and not re.search(r'[\x00-\x20\\]',x)
    except ValueError:return False
def rels(pairs):
    return '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+''.join(
        f'<Relationship Id="rId{i}" Type="{R}/{t}" Target="{esc(v)}"'+(' TargetMode="External"' if t=='hyperlink' else '')+'/>' for i,(t,v) in enumerate(pairs,1))+'</Relationships>'
def package(files,entry,types):
    files['_rels/.rels']=rels([('officeDocument',entry)])
    files['[Content_Types].xml']=('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'+''.join(f'<Override PartName="/{name}" ContentType="application/vnd.openxmlformats-officedocument.{kind}+xml"/>' for name,kind in types.items())+'</Types>')
    dst=io.BytesIO()
    with zipfile.ZipFile(dst,'w',zipfile.ZIP_DEFLATED) as z:
        for key,xml in files.items():
            ET.fromstring(xml);z.writestr(key,'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+xml)
    b=dst.getvalue()
    with zipfile.ZipFile(io.BytesIO(b)) as z:
        if z.testzip() or entry not in z.namelist():raise ValueError('成果校验未通过')
    return b
def word(v):
    refs=[]
    def para(val,style=0,header=False):
        color='FFFFFF' if header else '056E68' if style or link(val) else '16344B'
        size=[21,35,26,18][style]
        label=val
        if link(val):
            refs.append(('hyperlink',val));label='打开来源 ↗'
        prop='<w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="微软雅黑"/>'+('<w:b/>' if style in (1,2) or header else '')+f'<w:color w:val="{color}"/><w:sz w:val="{size}"/></w:rPr>'
        body='<w:r>'+prop+'<w:t xml:space="preserve">'+esc(label).replace('\n','</w:t><w:br/><w:t xml:space="preserve">')+'</w:t></w:r>'
        if link(val):body=f'<w:hyperlink r:id="rId{len(refs)}">'+body+'</w:hyperlink>'
        return '<w:p><w:pPr>'+('<w:keepNext/>' if style in (1,2) else '')+f'<w:spacing w:before="{190 if style==2 else 35}" w:after="85" w:line="295" w:lineRule="auto"/></w:pPr>'+body+'</w:p>'
    parts=[para('PathPony  /  小马助手      '+v['created']+'  北京时间',3),para(v['title'],1),para(v['goal']),para('结论与建议',2),para(v['answer'])]
    wide=any(len(t['columns'])>=6 for t in v['tables'])
    width=14800 if wide else 9820
    for table in v['tables']:
        parts.append(para(table['name'],2))
        cols=table['columns']
        weights=[2.4 if ('标题' in h or '内容' in h or '范围' in h or '关键词' in h) else 1.5 if h in ('账号','时间','来源时间','查询时间','来源','统计口径') else 1 for h in cols]
        sizes=[int(width*n/sum(weights)) for n in weights]
        parts.append('<w:tbl><w:tblPr><w:tblW w:w="'+str(width)+'" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>'+''.join(f'<w:gridCol w:w="{n}"/>' for n in sizes)+'</w:tblGrid>')
        for i,items in enumerate([cols]+table['rows']):
            bg='106A6A' if not i else 'E7F5F3' if i%2 else 'F4F8FA'
            parts.append('<w:tr><w:trPr><w:cantSplit/>'+('<w:tblHeader/>' if not i else '')+'</w:trPr>')
            for n,val in zip(sizes,items):
                parts.append(f'<w:tc><w:tcPr><w:tcW w:w="{n}" w:type="dxa"/><w:shd w:fill="{bg}"/></w:tcPr>'+para(val,3,not i)+'</w:tc>')
            parts.append('</w:tr>')
        parts.append('</w:tbl>')
    parts.append(para('数据范围与核对记录',2))
    for src in v['sources']:parts.append(para(src))
    page='w:w="16838" w:h="11906" w:orient="landscape"' if wide else 'w:w="11906" w:h="16838"'
    parts.append(f'<w:sectPr><w:pgSz {page}/><w:pgMar w:top="930" w:bottom="1000" w:left="990" w:right="990" w:header="480" w:footer="480" w:gutter="0"/></w:sectPr>')
    f={'word/document.xml':f'<w:document xmlns:w="{W}" xmlns:r="{R}"><w:body>'+''.join(parts)+'</w:body></w:document>','word/_rels/document.xml.rels':rels(refs)}
    return package(f,'word/document.xml',{'word/document.xml':'wordprocessingml.document.main'})

def excel(v):
    tables=[dict(name='任务摘要',columns=['项目','结论与范围'],rows=[['任务',v['goal']],['生成时间',v['created']+' 北京时间']]+[['结论与建议',line] for line in v['answer'].splitlines() if line]+[['来源',s] for s in v['sources']])]+v['tables']
    refs=[];names=[];f={};types={'xl/workbook.xml':'spreadsheetml.sheet.main','xl/styles.xml':'spreadsheetml.styles'}
    f['xl/styles.xml']=f'''<styleSheet xmlns="{S}"><fonts count="3"><font><name val="微软雅黑"/><sz val="10"/></font><font><b/><color rgb="FFFFFFFF"/><name val="微软雅黑"/><sz val="11"/></font><font><u/><color rgb="FF006E75"/><name val="微软雅黑"/><sz val="10"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF096864"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7F6F3"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4">'''+''.join(f'<xf numFmtId="0" fontId="{font}" fillId="{bg}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' for font,bg in [(0,0),(1,2),(0,3),(2,0)])+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
    for n,t in enumerate(tables,1):
        name=re.sub(r'[\\/:?*\[\]]','',t['name'])[:26]
        names.append(f'<sheet name="{n} {esc(name)}" sheetId="{n}" r:id="rId{n}"/>')
        path=f'worksheets/sheet{n}.xml';refs.append(('worksheet',path));types['xl/'+path]='spreadsheetml.worksheet'
        grid=[];urls=[];hyper=[];widths=[88 if n==1 and j==1 else 48 if any(k in x for k in ['标题','内容','关键词','范围']) else 24 if x in ['账号','时间','来源时间','查询时间','来源','统计口径'] else 17 for j,x in enumerate(t['columns'])]
        for i,vals in enumerate([t['columns']]+t['rows'],1):
            cells=[];height=29
            for j,val in enumerate(vals):
                loc=chr(65+j)+str(i)
                style=1 if i==1 else 2 if not i%2 else 0
                linked=not v.get('literal') and link(val)
                if linked:
                    urls.append(('hyperlink',val));hyper.append(f'<hyperlink ref="{loc}" r:id="rId{len(urls)}"/>');style=3
                if type(val) in (int,float) and abs(val)<10**15:cells.append(f'<c r="{loc}" s="{style}"><v>{val}</v></c>')
                else:
                    txt='打开来源 ↗' if linked else plain(val)
                    height=max(height,min(385,17*(2+sum(2 if ord(ch)>127 else 1 for ch in txt)//widths[j])))
                    cells.append(f'<c r="{loc}" s="{style}" t="inlineStr"><is><t xml:space="preserve">{esc(txt)}</t></is></c>')
            grid.append(f'<row r="{i}" ht="{height}" customHeight="1">'+''.join(cells)+'</row>')
        cols=''.join(f'<col min="{i}" max="{i}" width="{sz}" customWidth="1"/>' for i,sz in enumerate(widths,1))
        filt=f'<autoFilter ref="A1:{chr(64+len(widths))}{len(grid)}"/>' if n>1 and len(grid)>1 else ''
        extra='<hyperlinks>'+''.join(hyper)+'</hyperlinks>' if urls else ''
        if urls:f[f'xl/worksheets/_rels/sheet{n}.xml.rels']=rels(urls)
        f['xl/'+path]=f'<worksheet xmlns="{S}" xmlns:r="{R}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>{cols}</cols><sheetData>'+''.join(grid)+'</sheetData>'+filt+extra+'</worksheet>'
    f['xl/workbook.xml']=f'<workbook xmlns="{S}" xmlns:r="{R}"><sheets>'+''.join(names)+'</sheets></workbook>'
    f['xl/_rels/workbook.xml.rels']=rels(refs+[('styles','styles.xml')])
    return package(f,'xl/workbook.xml',types)
def create(v,fmt):
    for t in v['tables']:
        if not t['columns'] or any(len(r)!=len(t['columns']) for r in t['rows']):raise ValueError('表格列数不一致。')
    data=(excel if fmt=='xlsx' else word)(v)
    return v['title']+'-'+re.sub(r'\D','',v['created'])+'.'+fmt,data


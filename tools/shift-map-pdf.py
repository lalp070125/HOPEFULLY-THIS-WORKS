#!/usr/bin/env python3
"""Prints the Shift Board map as a PDF (docs/shift-map.pdf) from docs/shift-map.json. Dev tool only: needs reportlab.
   python3 tools/shift-map-pdf.py [out.pdf]"""
import json, os, sys
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from reportlab.lib.pagesizes import letter, landscape
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import BaseDocTemplate, PageTemplate, Frame, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether, Flowable
from reportlab.pdfbase.pdfmetrics import stringWidth

ROOT = os.path.join(os.path.dirname(__file__), '..')
M = json.load(open(os.path.join(ROOT, 'docs', 'shift-map.json')))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'docs', 'shift-map.pdf')
HUE = {'L1': '#1240e0', 'L2': '#0f8a6a', 'L3': '#6a3fd1', 'L4': '#20262e', 'L5': '#c2410c', 'L6': '#ff7a1a', 'L7': '#7a8699'}
BLUE = colors.HexColor('#1240e0'); INK = colors.HexColor('#0b0f1a'); MUTE = colors.HexColor('#4a5468'); ZONE = colors.HexColor('#eef2ff'); LINE = colors.HexColor('#d6ddf0')
PW, PH = landscape(letter); MARG = 36
made = datetime.fromisoformat(M['made'].replace('Z', '+00:00')).astimezone(ZoneInfo('America/Tijuana')).strftime('%b %-d, %Y %-I:%M %p')
nseg = sum(len(L['segments']) for L in M['layers']); nbtn = sum(len(s['buttons']) for L in M['layers'] for s in L['segments']); nfn = sum(len(s['code']) for L in M['layers'] for s in L['segments'])

def tint(hexc, a):
    c = colors.HexColor(hexc); return colors.Color(1 - (1 - c.red) * a, 1 - (1 - c.green) * a, 1 - (1 - c.blue) * a)

class Layers(Flowable):
    """the layer diagram: one band per layer, one box per segment"""
    def __init__(self, w):
        super().__init__(); self.w = w; self.lay()
    def lay(self):
        LEFT, GAP, CH, PADY = 140, 5, 19, 7
        y = 0; self.bands = []
        for L in M['layers']:
            x, row, chips = LEFT, 0, []
            for s in L['segments']:
                w = stringWidth(s['id'] + ' ', 'Helvetica-Bold', 9) + stringWidth(s['name'], 'Helvetica', 9) + 14
                if x + w > self.w - 8: x, row = LEFT, row + 1
                chips.append((s, x, row, w)); x += w + GAP
            rows = row + 1; h = max(44, PADY * 2 + rows * CH + (rows - 1) * GAP)
            self.bands.append((L, y, h, chips)); y += h + 5
        self.h = y; self.CH, self.GAP, self.PADY = CH, GAP, PADY
    def wrap(self, aw, ah):
        self.k = min(1, ah / self.h); return self.w * self.k, self.h * self.k
    def draw(self):
        c = self.canv; c.scale(self.k, self.k)
        for L, y, h, chips in self.bands:
            top = self.h - y; hue = HUE[L['id']]
            c.setFillColor(tint(hue, .1)); c.setStrokeColor(tint(hue, .5)); c.roundRect(0, top - h, self.w, h, 6, stroke=1, fill=1)
            c.setFillColor(colors.HexColor(hue)); c.roundRect(0, top - h, 5, h, 2.5, stroke=0, fill=1)
            name = L['name'].split(' (')[0]; sub = L['name'][len(name) + 2:-1] if '(' in L['name'] else ''
            c.setFont('Helvetica-Bold', 11); c.drawString(14, top - 16, L['id'])
            c.setFillColor(INK); c.setFont('Helvetica-Bold', 9.5); c.drawString(14, top - 29, name)
            if sub: c.setFillColor(MUTE); c.setFont('Helvetica', 8.5); c.drawString(14, top - 40, sub)
            for s, x, row, w in chips:
                cy = top - self.PADY - row * (self.CH + self.GAP) - self.CH
                c.setFillColor(colors.white); c.setStrokeColor(colors.HexColor(hue)); c.roundRect(x, cy, w, self.CH, 4, stroke=1, fill=1)
                c.setFillColor(colors.HexColor(hue)); c.setFont('Helvetica-Bold', 9); c.drawString(x + 7, cy + 6.5, s['id'])
                c.setFillColor(INK); c.setFont('Helvetica', 9); c.drawString(x + 7 + stringWidth(s['id'] + ' ', 'Helvetica-Bold', 9), cy + 6.5, s['name'])

class Flow(Flowable):
    """how one tap travels, and the test copy next to the live board"""
    def __init__(self, w): super().__init__(); self.w = w; self.h = 300
    def wrap(self, aw, ah): return self.w, self.h
    def arrow(self, x1, y1, x2, y2, dash=False):
        c = self.canv; c.setStrokeColor(INK); c.setLineWidth(1.4); c.setDash(4, 3) if dash else c.setDash()
        c.line(x1, y1, x2, y2); c.setDash()
        import math; a = math.atan2(y2 - y1, x2 - x1); p = c.beginPath(); p.moveTo(x2, y2)
        p.lineTo(x2 - 8 * math.cos(a - .4), y2 - 8 * math.sin(a - .4)); p.lineTo(x2 - 8 * math.cos(a + .4), y2 - 8 * math.sin(a + .4)); p.close()
        c.setFillColor(INK); c.drawPath(p, stroke=0, fill=1)
    def box(self, x, y, w, h, hue, lines, title=None, foot=None):
        c = self.canv; c.setFillColor(tint(hue, .12)); c.setStrokeColor(colors.HexColor(hue)); c.roundRect(x, y, w, h, 7, stroke=1, fill=1)
        ty = y + h - 18
        if title: c.setFillColor(INK); c.setFont('Helvetica-Bold', 11); c.drawString(x + 10, ty, title); ty -= 18
        for t in lines: c.setFillColor(MUTE); c.setFont('Helvetica', 9); c.drawString(x + 10, ty, t); ty -= 13
        if foot: c.setFillColor(colors.HexColor(hue)); c.setFont('Helvetica-Bold', 10); c.drawString(x + 10, y + 10, foot)
    def draw(self):
        c = self.canv; flow = [('Her tap', 'L1', 'a button on a page'), ('Tool', 'L6', 'its own segment'), ('Engine', 'L5', 'places people, lunches'), ('Data', 'L2', 'one saved document'), ('Saving', 'L3', 'phone copy, then server'), ('Server', 'L4', 'shift.json on the volume')]
        step = self.w / len(flow); y = self.h - 64
        c.setFillColor(INK); c.setFont('Helvetica-Bold', 13); c.drawString(0, self.h - 10, 'How one tap travels')
        for i, (t, l, s) in enumerate(flow):
            x = i * step; w = step - 26; hue = HUE[l]
            c.setFillColor(tint(hue, .12)); c.setStrokeColor(colors.HexColor(hue)); c.roundRect(x, y, w, 44, 6, stroke=1, fill=1)
            c.setFillColor(colors.HexColor(hue)); c.setFont('Helvetica-Bold', 10); c.drawString(x + 8, y + 30, l)
            c.setFillColor(INK); c.setFont('Helvetica-Bold', 10); c.drawString(x + 30, y + 30, t)
            c.setFillColor(MUTE); c.setFont('Helvetica', 7.5); c.drawString(x + 8, y + 12, s)
            if i < len(flow) - 1: self.arrow(x + w + 2, y + 22, x + step - 3, y + 22)
        c.setFillColor(INK); c.setFont('Helvetica-Bold', 13); c.drawString(0, self.h - 100, 'Her board and the test copy')
        bw = 290; by = 0; bh = 172
        self.box(0, by, bw, bh, '#0f8a6a', ['page /shift', 'shift.js · shift.css · shift.html', 'API /api/shift/*', 'data shift.json (+ history, requests, opens)', 'phone keys shift-*'], 'Live board (hers)', 'Never touched by a test')
        self.box(self.w - bw, by, bw, bh, '#ff7a1a', ['page /shift-lab', 'shift-lab.js · shift-lab.css · shift-lab.html', 'API /api/shift-lab/* (same routes)', 'data shift-lab.json (+ its own copies)', 'phone keys lab-*'], 'Test copy', 'Changes go here first')
        mid = self.w / 2
        self.arrow(self.w - bw - 4, by + 120, bw + 4, by + 120)
        c.setFillColor(INK); c.setFont('Helvetica-Bold', 10); c.drawCentredString(mid, by + 128, 'promote-lab.js'); c.setFont('Helvetica', 9); c.drawCentredString(mid, by + 106, 'code only, when Luis says')
        self.arrow(bw + 4, by + 60, self.w - bw - 4, by + 60, dash=True)
        c.drawCentredString(mid, by + 68, 'her data, copied once'); c.drawCentredString(mid, by + 46, 'when the test copy first started')

H1 = ParagraphStyle('h1', fontName='Helvetica-Bold', fontSize=26, leading=30, textColor=colors.white)
SUB = ParagraphStyle('sub', fontName='Helvetica', fontSize=11, leading=15, textColor=colors.HexColor('#dfe6ff'))
H2 = ParagraphStyle('h2', fontName='Helvetica-Bold', fontSize=16, leading=20, spaceBefore=4, spaceAfter=4)
P = ParagraphStyle('p', fontName='Helvetica', fontSize=10, leading=14, textColor=MUTE)
SEGH = ParagraphStyle('sh', fontName='Helvetica-Bold', fontSize=11.5, leading=14)
CELL = ParagraphStyle('c', fontName='Helvetica', fontSize=8, leading=10)
MONO = ParagraphStyle('m', fontName='Courier', fontSize=8, leading=10)
esc = lambda s: str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')

def cover(c, doc):
    c.saveState()
    if doc.page == 1:
        c.setFillColor(BLUE); c.rect(0, PH - 118, PW, 118, stroke=0, fill=1)
        c.setFillColor(colors.white); c.setFont('Helvetica-Bold', 26); c.drawString(MARG, PH - 52, 'Shift Board, mapped in 7 layers')
        c.setFont('Helvetica', 11); c.setFillColor(colors.HexColor('#dfe6ff'))
        c.drawString(MARG, PH - 74, 'Every tool she uses is its own segment, tied to the exact code behind it. A change touches only its segment, on the test copy first.')
        x = MARG
        for n, t in [('7', 'layers'), (str(nseg), 'segments'), (str(nfn), 'pieces of code'), (str(nbtn), 'buttons and lists')]:
            c.setFillColor(colors.white); c.setFont('Helvetica-Bold', 16); c.drawString(x, PH - 102, n); c.setFont('Helvetica', 9.5); c.setFillColor(colors.HexColor('#dfe6ff')); c.drawString(x + stringWidth(n, 'Helvetica-Bold', 16) + 5, PH - 102, t); x += 140
    c.setFillColor(MUTE); c.setFont('Helvetica', 8); c.drawString(MARG, 18, 'Shift Board map · built from %s, %s Pacific · page %d' % (M['file'], made, doc.page))
    c.restoreState()

doc = BaseDocTemplate(OUT, pagesize=landscape(letter), leftMargin=MARG, rightMargin=MARG, topMargin=MARG, bottomMargin=34, title='Shift Board map', author='Shift Board')
fw = PW - 2 * MARG
doc.addPageTemplates([PageTemplate(id='first', frames=[Frame(MARG, 30, fw, PH - 118 - 36, id='f1')], onPage=cover, autoNextPageTemplate='rest'),
                      PageTemplate(id='rest', frames=[Frame(MARG, 34, fw, PH - MARG - 34, id='f2')], onPage=cover)])
story = [Paragraph('Top is what she sees, bottom is the server. L6 holds one box per tool on her board.', P), Spacer(1, 4), Layers(fw), PageBreak(),
         Flow(fw), Spacer(1, 16), Paragraph('How a change is made', H2)]
rules = ['Find the segment the request is about. Only its functions, elements and files change.', 'Make it on the test copy first (/shift-lab). Her board and data stay as they are.',
         'Run the map check: node tools/shift-map.js --check (and --lab). It fails if any mapped piece or any of the %d buttons went missing.' % nbtn,
         'When Luis says to switch, node tools/promote-lab.js copies the code to her board; then the map is rebuilt with --write.']
story.append(Table([[Paragraph('<b><font color="#1240e0" size="13">%d</font></b><br/>%s' % (i + 1, esc(r)), ParagraphStyle('r', fontName='Helvetica', fontSize=9.5, leading=13)) for i, r in enumerate(rules)]],
                   colWidths=[fw / 4] * 4, style=TableStyle([('BACKGROUND', (0, 0), (-1, -1), ZONE), ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('LINEAFTER', (0, 0), (-2, -1), 4, colors.white), ('TOPPADDING', (0, 0), (-1, -1), 8), ('BOTTOMPADDING', (0, 0), (-1, -1), 10), ('LEFTPADDING', (0, 0), (-1, -1), 10)])))
for L in M['layers']:
    hue = colors.HexColor(HUE[L['id']])
    story += [PageBreak(), Paragraph('<font color="%s">%s %s</font>' % (HUE[L['id']], L['id'], esc(L['name'])), H2), Paragraph(esc(L['what']), P), Spacer(1, 6)]
    for s in L['segments']:
        block = [Paragraph('<font color="%s">%s</font> %s' % (HUE[L['id']], s['id'], esc(s['name'])), SEGH), Paragraph(esc(s['what']), P)]
        rows = [[Paragraph('<b>Code</b>', CELL), Paragraph('<b>Where</b>', CELL), Paragraph('<b>Code</b>', CELL), Paragraph('<b>Where</b>', CELL)]]
        code = s['code']; half = (len(code) + 1) // 2
        for i in range(half):
            r = []
            for c in (code[i], code[i + half] if i + half < len(code) else None):
                r += [Paragraph(esc(c['fn']), MONO), Paragraph(esc(c['at']), CELL)] if c else ['', '']
            rows.append(r)
        if code:
            block.append(Table(rows, colWidths=[fw * .22, fw * .28, fw * .22, fw * .28], style=TableStyle([('LINEBELOW', (0, 0), (-1, -1), .4, LINE), ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('TOPPADDING', (0, 0), (-1, -1), 1.5), ('BOTTOMPADDING', (0, 0), (-1, -1), 1.5), ('LEFTPADDING', (0, 0), (-1, -1), 2)])))
        extra = []
        if s['ids']: extra.append('Elements: ' + ', '.join('#' + esc(x) for x in s['ids']))
        if s['files']: extra.append('Files: ' + ', '.join(esc(x) for x in s['files']))
        if s['buttons']: extra.append('Buttons and lists: ' + '; '.join(esc(b['label']) for b in s['buttons']))
        for e in extra: block.append(Paragraph(e, CELL))
        block.append(Spacer(1, 10))
        t = Table([[block]], colWidths=[fw], style=TableStyle([('LINEBEFORE', (0, 0), (0, -1), 3, hue), ('LEFTPADDING', (0, 0), (-1, -1), 10), ('TOPPADDING', (0, 0), (-1, -1), 2)]))
        story.append(t)
story += [PageBreak(), Paragraph('Full inventory of buttons and pick lists', H2), Paragraph('%d in all. The map check fails if one of these disappears.' % nbtn, P), Spacer(1, 6)]
inv = [(b, s['id']) for L in M['layers'] for s in L['segments'] for b in s['buttons']]
rows = [[Paragraph('<b>%s</b>' % h, CELL) for h in ('#', 'Kind', 'Label', 'Segment', 'Where')]]
for i, (b, sid) in enumerate(inv): rows.append([Paragraph(str(i + 1), CELL), Paragraph(esc(b['kind']), CELL), Paragraph(esc(b['label']), CELL), Paragraph(sid, CELL), Paragraph(esc(b['at']), CELL)])
story.append(Table(rows, colWidths=[fw * .05, fw * .11, fw * .52, fw * .1, fw * .22], repeatRows=1, style=TableStyle([('LINEBELOW', (0, 0), (-1, -1), .4, LINE), ('BACKGROUND', (0, 0), (-1, 0), ZONE), ('TOPPADDING', (0, 0), (-1, -1), 1.5), ('BOTTOMPADDING', (0, 0), (-1, -1), 1.5)])))
doc.build(story)
print('Wrote', OUT)

"""Build the Chinese product brief from the checked-in cover and gameplay captures.

Run with Python 3, ReportLab 4 and Pillow. Windows fonts are used by default.
Set FIRST_SHIFT_FONT_DIR to a folder containing the four listed fonts elsewhere.
"""
import os
from io import BytesIO
from pathlib import Path

from PIL import Image
from reportlab import rl_config
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import ImageReader

ROOT = Path(__file__).resolve().parents[1]
DOC = ROOT / "docs"
QA = DOC / "qa/v043/integrated"
FONTS = Path(os.environ.get("FIRST_SHIFT_FONT_DIR", Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"))
W, H = 960, 668
INK, DEEP, PAPER = "#10202B", "#0B1822", "#F4F1E8"
SNOW, ICE, AMBER = "#FFF9EB", "#A8C8D3", "#FF9D53"
RUST, SLATE, RULE = "#A53B16", "#415863", "#C1C6BC"
PLAY = "https://jclluo.github.io/first-shift-sample/"
REPO = "https://github.com/jclluo/first-shift-sample"
OUT = DOC / "First-Shift-Product-Brief.pdf"


def build():
    rl_config.useA85 = 0  # Store JPEGs as binary streams.
    for name, file in {"body": "msyh.ttc", "bold": "msyhbd.ttc",
                       "mono": "consolab.ttf", "num": "arialbd.ttf"}.items():
        pdfmetrics.registerFont(TTFont(name, str(FONTS / file)))
    pdf = Canvas(str(OUT), pagesize=(W, H), pageCompression=1, invariant=1, lang="zh-CN")
    pdf.setTitle("春班 · FIRST SHIFT | 产品简介 v0.4.3")
    pdf.setAuthor("First Shift")
    pdf.setSubject("桌面单人试玩 · 工厂自动化、封冬区搜刮与塔防")

    def box(x, y, w, h, color):
        pdf.setFillColor(HexColor(color))
        pdf.rect(x, H - y - h, w, h, stroke=0, fill=1)

    def label(x, y, text, size=15, font="body", color=INK, limit=None, right=False):
        width = pdfmetrics.stringWidth(text, font, size)
        if right:
            x -= width
        if x < 0 or x + width > W or (limit and width > limit):
            raise ValueError(f"Text too wide ({width:.1f}): {text}")
        missing = [ch for ch in text if ord(ch) not in pdfmetrics.getFont(font).face.charToGlyph]
        if missing:
            raise ValueError(f"Missing glyphs: {missing}")
        pdf.setFillColor(HexColor(color))
        pdf.setFont(font, size)
        pdf.drawString(x, H - y, text)

    def shot(file, x, y, w, h, zoom=1, center=(.5, .5)):
        # Keep the original JPEG cover. Encode the lossless game captures as
        # full-resolution DCT streams for the PDF without changing source files.
        if file.suffix == ".png":
            stream = BytesIO()
            with Image.open(file) as source:
                source.convert("RGB").save(stream, "JPEG", quality=91, optimize=True, subsampling=0)
            stream.seek(0)
            reader = ImageReader(stream)
        else:
            reader = ImageReader(str(file))
        iw, ih = reader.getSize()
        scale = max(w / iw, h / ih) * zoom
        iw, ih = iw * scale, ih * scale
        left = max(w - iw, min(0, w / 2 - center[0] * iw))
        top = max(h - ih, min(0, h / 2 - center[1] * ih))
        pdf.saveState()
        frame = pdf.beginPath()
        frame.rect(x, H - y - h, w, h)
        pdf.clipPath(frame, stroke=0)
        pdf.drawImage(reader, x + left, H - y - top - ih, iw, ih)
        pdf.restoreState()

    def page(index, name, night=False):
        pdf.bookmarkPage(str(index))
        pdf.addOutlineEntry(name, str(index))
        box(0, 0, W, H, DEEP if night else PAPER)
        if index != 1:
            accent, text = (AMBER, ICE) if night else (RUST, SLATE)
            box(42, 27, 7, 14, accent)
            label(59, 39, "FIRST SHIFT   /   SFT-4016", 13, "mono", text)
            label(918, 39, f"PRODUCT BRIEF    {index:02} / 03", 13, "mono", text, right=True)
            box(42, 55, 876, 1, "#35505B" if night else RULE)

    def link(x, y, w, text, url, primary):
        box(x, y, w, 42, AMBER if primary else "#203B49")
        label(x+16, y+27, text, 15, "bold", DEEP if primary else SNOW, w-30)
        pdf.linkURL(url, (x, H-y-42, x+w, H-y), relative=0, thickness=0)

    page(1, "春班 · 早班交接", True)
    shot(DOC / "cover.jpg", 0, 0, W, 540)
    box(0, 540, W, 3, AMBER)
    label(42, 578, "春班   /   产品简介       V0.4.3", 15, "bold", AMBER)
    label(918, 578, "DESKTOP    /    SOLO    /    01", 13, "mono", ICE, right=True)
    label(42, 620, "春天到了，冬管局还在拆城。", 30, "bold", SNOW)
    label(42, 648, "你是早班维修工偶 SHIFT-01。接回一条断掉的传送带，让这座城一点点暖起来。", 15, "body", ICE, 680)
    label(918, 617, "自动化建厂 × 限时搜刮 × 塔防", 16, "bold", SNOW, right=True)
    label(918, 647, "桌面浏览器   /   单人   /   简体中文", 14, "body", ICE, right=True)
    pdf.showPage()

    page(2, "第一趟带回机芯，下一趟让产线接手")
    label(42, 109, "第一趟背回机芯，下一趟让产线接手", 33, "bold")
    label(42, 145, "为了多供暖 11 天，冬管局拆掉了气象站。再也没有设备能告诉它，冬天已经结束了。", 17, "body", SLATE)
    panels = [
        (QA / "v043-anchors.png", (.51, .48), "01", "接通维修站",
         ["炉子已经烧热，铁板却堆在断带前。", "拖出一条线，绕开旧墙，让铁板入库。", "再接上煤电，路灯就会接替车灯。"]),
        (ROOT / "screenshots/v041/brute.png", (.55, .46), "02", "摸黑进车辆段",
         ["背包里已有一枚机芯，前面还有个柜子。", "开保险柜要三秒，手电也会跟着转过去。", "身后响起履带声。还要继续吗？"]),
        (ROOT / "screenshots/v041/green.png", (.53, .55), "03", "让旧设备复工",
         ["守住信标，积雪退去，旧机床露了出来。", "装上拆解机，把机芯一路送回维修站。", "下次出门，你可以从这里走得更远。"])
    ]
    for i, (file, center, num, title, lines) in enumerate(panels):
        x = 42 + i*298
        shot(file, x, 177, 280, 211, 1.14, center)
        box(x, 388, 280, 3, RUST)
        label(x, 430, num, 18, "mono", RUST)
        label(x+37, 430, title, 22, "bold")
        for j, line in enumerate(lines):
            label(x, 466+25*j, line, 14.3, "body", SLATE, 280)
    box(42, 552, 876, 1, RULE)
    label(42, 589, "听风雪里的机器", 18, "bold", RUST)
    label(211, 589, "进入封冬区，配乐渐渐隐去。停下脚步，听清机器从哪边来，回到灯下时曲子还在继续。", 15, "body", INK, 707)
    label(42, 638, "实机画面   /   铺带规划 v0.4.3     ·     旧城车辆段与接管后的温室 v0.4.1", 12, "body", SLATE)
    label(918, 638, "FIELD NOTES    /    02", 12, "mono", SLATE, right=True)
    pdf.showPage()

    page(3, "一座维修站，三次接管", True)
    label(42, 109, "一座维修站，三次接管", 33, "bold", SNOW)
    label(42, 146, "越深入封冬区，滤芯就耗得越快。带着套件抵达信标，守住它，让防线变成下一次出发的地方。", 16, "body", ICE)
    shot(QA / "v043-preview-3.png", 464, 180, 454, 271, 1.29, (.5, .52))
    label(464, 474, "中央热井   /   v0.4.3 实机接管演出", 12, "body", ICE)
    for x, title in [(42, "出勤地点"), (235, "野外续航"), (349, "守点时长")]:
        label(x, 196, title, 14, "bold", ICE)
    for i, (name, air, hold) in enumerate([("旧城车辆段", "90", "40"), ("温室化工区", "69.2", "50"), ("中央热井", "50", "60")]):
        y = 211+i*57
        box(42, y, 388, 1, "#36505A")
        label(42, y+37, name, 19, "bold", SNOW)
        for x, value, color in [(235, air, ICE), (349, hold, AMBER)]:
            label(x, y+37, value, 23, "num", color)
            label(x+pdfmetrics.stringWidth(value,"num",23)+6, y+36, "秒", 13, "body", color)
    box(42, 382, 388, 1, "#36505A")
    label(42, 409, "主仓装满，另带三枚备用滤芯。返程还要算上负重。", 14, "body", ICE, 388)
    label(42, 446, "只有 50 秒，怎么守 60 秒？", 18, "bold", AMBER)
    label(42, 474, "部署后，信标旁会融出一圈暖地。站进去就能回充。", 14, "body", SNOW, 388)
    box(42, 502, 876, 1, "#36505A")
    label(42, 544, "从哪儿开始", 21, "bold", SNOW)
    label(42, 577, "选「快速体验」，约三分钟守一座信标。选「开始早班」，从断掉的铁线一步步建起工厂。", 15, "body", ICE)
    link(42, 603, 159, "在线试玩   ↗", PLAY, True)
    link(214, 603, 167, "GitHub 项目   ↗", REPO, False)
    label(918, 620, "Chrome / Edge    ·    键盘与鼠标    ·    支持单文件离线游玩", 13, "body", SNOW, right=True)
    label(918, 643, "本册介绍 v0.4.3。在线版本以网页为准，2–4 人档仅调整难度。", 12, "body", ICE, right=True)
    pdf.showPage()
    pdf.save()


if __name__ == "__main__":
    build()

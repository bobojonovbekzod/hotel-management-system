"""Adminlar uchun subtitrli video darslik (1080x1920, 25 fps):
Oylik ijarachilar muddatini uzaytirish, chiqish sanasini to'g'ri belgilash va qisman to'lov (qarzdorlik) kiritish qoidalari."""
import math
import subprocess
import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H, FPS = 1080, 1920, 25
OUT = sys.argv[1]
SRT = sys.argv[2]

FONT_DIR = '/System/Library/Fonts/Supplemental/'
def F(size, bold=False):
    return ImageFont.truetype(FONT_DIR + ('Arial Bold.ttf' if bold else 'Arial.ttf'), size)

BG = (241, 245, 249)
INK = (15, 23, 42)
MUTED = (100, 116, 139)
TEAL = (13, 148, 136)
TEAL_LIGHT = (204, 251, 241)
INDIGO = (79, 70, 229)
INDIGO_LIGHT = (224, 231, 255)
AMBER = (245, 158, 11)
AMBER_LIGHT = (254, 243, 199)
ROSE = (225, 29, 72)
ROSE_LIGHT = (255, 228, 230)
EMERALD = (16, 185, 129)
EMERALD_LIGHT = (209, 250, 229)
BLUE = (37, 99, 235)
WHITE = (255, 255, 255)

def wrap(draw, text, font, maxw):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if draw.textlength(t, font=font) <= maxw:
            cur = t
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines

def text_center(d, cx, y, text, font, fill, maxw=900, gap=10):
    for line in wrap(d, text, font, maxw):
        tw = d.textlength(line, font=font)
        d.text((cx - tw / 2, y), line, font=font, fill=fill)
        y += font.size + gap
    return y

def check_icon(d, cx, cy, s, color, bg=WHITE):
    d.ellipse([cx - s, cy - s, cx + s, cy + s], fill=color)
    d.line([(cx - s * 0.45, cy + s * 0.02), (cx - s * 0.1, cy + s * 0.38), (cx + s * 0.5, cy - s * 0.35)], fill=bg, width=max(4, int(s * 0.2)), joint='curve')

def cross_icon(d, cx, cy, s, color, bg=WHITE):
    d.ellipse([cx - s, cy - s, cx + s, cy + s], fill=color)
    r = s * 0.42
    w = max(4, int(s * 0.2))
    d.line([(cx - r, cy - r), (cx + r, cy + r)], fill=bg, width=w)
    d.line([(cx + r, cy - r), (cx - r, cy + r)], fill=bg, width=w)

def button(d, box, label, fill, fg=WHITE, font=None, radius=24):
    font = font or F(32, True)
    d.rounded_rectangle(box, radius=radius, fill=fill)
    lines = label.split('\n')
    total = len(lines) * (font.size + 6)
    y = (box[1] + box[3]) / 2 - total / 2
    for line in lines:
        tw = d.textlength(line, font=font)
        d.text(((box[0] + box[2]) / 2 - tw / 2, y), line, font=font, fill=fg)
        y += font.size + 6

def modal_frame(base, title_text, guest_text, active_tab, content_fn, top=250):
    """HotelBase Xona Boshqaruvi modal oynasi."""
    pw, ph = 860, 1140
    x0 = (W - pw) // 2
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle([x0 + 8, top + 20, x0 + pw + 8, top + ph + 20], radius=48, fill=(15, 23, 42, 75))
    shadow = shadow.filter(ImageFilter.GaussianBlur(22))
    base.alpha_composite(shadow)

    d = ImageDraw.Draw(base)
    d.rounded_rectangle([x0, top, x0 + pw, top + ph], radius=44, fill=WHITE, outline=(203, 213, 225), width=4)

    # Header
    d.text((x0 + 44, top + 38), title_text, font=F(42, True), fill=INK)
    d.rounded_rectangle([x0 + 44, top + 98, x0 + 520, top + 150], radius=14, fill=(248, 250, 252), outline=(226, 232, 240), width=2)
    d.text((x0 + 62, top + 110), guest_text, font=F(28, True), fill=(51, 65, 85))

    # Tabs: Check-out | To'lov qo'shish | Muddatni uzaytirish
    tabs = [
        ('checkout', 'Check-out', (x0 + 44, top + 175, x0 + 230, top + 235)),
        ('payment', "To'lov qo'shish", (x0 + 246, top + 175, x0 + 505, top + 235)),
        ('extend', 'Muddatni uzaytirish', (x0 + 521, top + 175, x0 + 816, top + 235)),
    ]
    for key, lab, box in tabs:
        is_act = (key == active_tab)
        d.rounded_rectangle(box, radius=16, fill=BLUE if is_act else (241, 245, 249))
        tw = d.textlength(lab, font=F(26, True))
        d.text(((box[0] + box[2]) / 2 - tw / 2, box[1] + 15), lab, font=F(26, True), fill=WHITE if is_act else MUTED)

    d.line([(x0 + 44, top + 252), (x0 + pw - 44, top + 252)], fill=(226, 232, 240), width=3)
    content_fn(d, x0 + 44, top + 275, pw - 88, ph - 300)
    return (x0, top, pw, ph)

# ---------- SAHNALAR ----------

def title_card(base, t):
    d = ImageDraw.Draw(base)
    d.rounded_rectangle([70, 360, W - 70, 1340], radius=56, fill=INDIGO)
    check_icon(d, W / 2, 540, 76, WHITE, bg=INDIGO)
    text_center(d, W / 2, 670, 'Adminlar uchun darslik:', F(54, True), INDIGO_LIGHT)
    text_center(d, W / 2, 755, 'Oylik ijarachi muddatini', F(62, True), WHITE)
    text_center(d, W / 2, 835, "uzaytirish va to'lov olish", F(62, True), WHITE)
    d.rounded_rectangle([160, 960, W - 160, 1080], radius=28, fill=(55, 48, 163))
    text_center(d, W / 2, 998, 'Qarzdorlik va chiqish sanasini xatosiz yuritish', F(34, True), WHITE)
    text_center(d, W / 2, 1170, 'Family Hotel · HotelBase', F(38), INDIGO_LIGHT)

def scr_wrong_extend(base, t):
    def content(d, x, y, w, h):
        # Xato banner
        d.rounded_rectangle([x, y, x + w, y + 100], radius=20, fill=ROSE_LIGHT, outline=ROSE, width=3)
        cross_icon(d, x + 55, y + 50, 28, ROSE)
        d.text((x + 105, y + 18), "KO'P QILINADIGAN XATO!", font=F(32, True), fill=ROSE)
        d.text((x + 105, y + 58), "Tarif: 1 000 000 so'm, mijoz 500 000 berdi", font=F(26, True), fill=INK)

        # Joriy chiqish
        d.rounded_rectangle([x, y + 125, x + w, y + 215], radius=18, fill=(248, 250, 252), outline=(226, 232, 240), width=2)
        d.text((x + 24, y + 138), 'Joriy chiqish vaqti:', font=F(24), fill=MUTED)
        d.text((x + 24, y + 170), '22.11.2026 10:00', font=F(32, True), fill=INK)

        # Yangi chiqish (1 oyga surilgan)
        d.text((x, y + 240), 'Yangi chiqish vaqti (1 oyga surilgan):', font=F(28, True), fill=INK)
        d.rounded_rectangle([x, y + 282, x + w, y + 365], radius=18, fill=WHITE, outline=(203, 213, 225), width=3)
        d.text((x + 24, y + 306), '22.12.2026 10:00  (+1 oy)', font=F(32, True), fill=INK)

        # Uzaytirish summasiga xato 500 000 yozilgan
        d.text((x, y + 390), "Uzaytirish summasi (so'm) — XATO YOZILGAN:", font=F(28, True), fill=ROSE)
        d.rounded_rectangle([x, y + 432, x + w, y + 520], radius=18, fill=ROSE_LIGHT, outline=ROSE, width=4)
        d.text((x + 24, y + 456), '500 000   (1 000 000 o\'rniga!)', font=F(34, True), fill=ROSE)

        # Checkbox checked
        d.rounded_rectangle([x, y + 545, x + w, y + 645], radius=18, fill=(248, 250, 252), outline=(203, 213, 225), width=2)
        d.rounded_rectangle([x + 24, y + 575, x + 64, y + 615], radius=8, fill=BLUE)
        d.text((x + 33, y + 576), '✓', font=F(30, True), fill=WHITE)
        d.text((x + 84, y + 562), "To'lov hozir qabul qilindi", font=F(28, True), fill=INK)
        d.text((x + 84, y + 600), "Kassaga 500 000 so'm kirim qilinadi", font=F(24), fill=MUTED)

        # Oqibat qutisi
        d.rounded_rectangle([x, y + 675, x + w, y + 815], radius=22, fill=INK)
        text_center(d, x + w / 2, y + 695, 'OQIBATI: Muddat 22.12.2026 gacha uzaydi,', F(29, True), WHITE, w - 40)
        text_center(d, x + w / 2, y + 740, "lekin QARZ: 0 so'm bo'lib qoldi! (500 000 qarz yo'qoldi!)", F(29, True), (253, 164, 175), w - 40)

    modal_frame(base, 'Xona #209 Boshqaruvi', 'Sanjarbek Xudayberganov (Oylik: 1 000 000)', 'extend', content)

def scr_date_rule(base, t):
    def content(d, x, y, w, h):
        d.rounded_rectangle([x, y, x + w, y + 95], radius=20, fill=EMERALD_LIGHT, outline=EMERALD, width=3)
        check_icon(d, x + 55, y + 47, 28, EMERALD)
        d.text((x + 105, y + 16), '1-QADAM: CHIQISH SANASI QOIDASI', font=F(30, True), fill=(6, 95, 70))
        d.text((x + 105, y + 54), "Oldindan to'lov qilganda kun kuyib ketmasin!", font=F(25, True), fill=INK)

        # Misol: 205-xona Shaxzod Tuxtaboyev
        d.rounded_rectangle([x, y + 125, x + w, y + 290], radius=20, fill=(248, 250, 252), outline=(203, 213, 225), width=2)
        d.text((x + 28, y + 145), "To'lov qilgan kuni:  16.11.2026 (6 kun oldin)", font=F(29, True), fill=MUTED)
        d.text((x + 28, y + 195), 'Joriy chiqish vaqti: 22.11.2026 10:00', font=F(32, True), fill=BLUE)
        d.text((x + 28, y + 242), 'Qoida: Yangi 1 oy JORIY CHIQISH SANASIDAN qo\'shiladi!', font=F(26, True), fill=INK)

        # Noto'g'ri vs To'g'ri
        d.rounded_rectangle([x, y + 320, x + w, y + 435], radius=20, fill=ROSE_LIGHT, outline=ROSE, width=3)
        cross_icon(d, x + 55, y + 377, 28, ROSE)
        d.text((x + 105, y + 340), "NOTO'G'RI:  16.12.2026", font=F(32, True), fill=ROSE)
        d.text((x + 105, y + 382), "(Mijozning 16.11 dan 22.11 gacha 6 kuni kuyib ketadi)", font=F(25), fill=INK)

        d.rounded_rectangle([x, y + 465, x + w, y + 590], radius=20, fill=EMERALD_LIGHT, outline=EMERALD, width=4)
        check_icon(d, x + 55, y + 527, 30, EMERALD)
        d.text((x + 105, y + 485), "TO'G'RI:  22.11.2026 + 1 oy = 22.12.2026", font=F(32, True), fill=(6, 95, 70))
        d.text((x + 105, y + 532), "(Avvalgi muddati tugagan kundan boshlab +1 oy)", font=F(26, True), fill=INK)

        button(d, [x, y + 640, x + w, y + 735], 'Yangi chiqish vaqti: 22.12.2026 10:00', INDIGO)

    modal_frame(base, 'Xona #205 Boshqaruvi', 'Shaxzod Tuxtaboyev (Oylik: 1 000 000)', 'extend', content)

def scr_full_payment(base, t):
    def content(d, x, y, w, h):
        d.rounded_rectangle([x, y, x + w, y + 95], radius=20, fill=EMERALD_LIGHT, outline=EMERALD, width=3)
        check_icon(d, x + 55, y + 47, 28, EMERALD)
        d.text((x + 105, y + 16), "1-HOLAT: TO'LIQ 1 OYLIK TO'LOV (1 000 000)", font=F(28, True), fill=(6, 95, 70))
        d.text((x + 105, y + 54), "Mijoz oylik pulni to'liq bergan bo'lsa:", font=F(25, True), fill=INK)

        d.rounded_rectangle([x, y + 120, x + w, y + 205], radius=18, fill=(248, 250, 252), outline=(226, 232, 240), width=2)
        d.text((x + 24, y + 132), 'Joriy chiqish vaqti:', font=F(24), fill=MUTED)
        d.text((x + 24, y + 162), '22.11.2026 10:00', font=F(30, True), fill=INK)

        d.text((x, y + 225), 'Yangi chiqish vaqti (+1 oy):', font=F(27, True), fill=INK)
        d.rounded_rectangle([x, y + 265, x + w, y + 345], radius=18, fill=WHITE, outline=EMERALD, width=3)
        d.text((x + 24, y + 288), '22.12.2026 10:00', font=F(32, True), fill=INK)

        d.text((x, y + 368), "Uzaytirish summasi (To'liq oylik tarif):", font=F(27, True), fill=INK)
        d.rounded_rectangle([x, y + 408, x + w, y + 490], radius=18, fill=WHITE, outline=EMERALD, width=4)
        d.text((x + 24, y + 430), "1 000 000 so'm", font=F(34, True), fill=(6, 95, 70))

        # Checkbox ON
        d.rounded_rectangle([x, y + 515, x + w, y + 615], radius=18, fill=EMERALD_LIGHT, outline=EMERALD, width=3)
        d.rounded_rectangle([x + 24, y + 545, x + 64, y + 585], radius=8, fill=EMERALD)
        d.text((x + 33, y + 546), '✓', font=F(30, True), fill=WHITE)
        d.text((x + 84, y + 530), "To'lov hozir qabul qilindi (BELGILANADI)", font=F(27, True), fill=INK)
        d.text((x + 84, y + 568), "Kassaga 1 000 000 so'm kirim qilinadi", font=F(24, True), fill=(6, 95, 70))

        button(d, [x, y + 650, x + w, y + 745], 'Muddatni uzaytirishni saqlash', BLUE)

    modal_frame(base, 'Xona #205 Boshqaruvi', 'Shaxzod Tuxtaboyev (Oylik: 1 000 000)', 'extend', content)

def scr_partial_step1(base, t):
    def content(d, x, y, w, h):
        d.rounded_rectangle([x, y, x + w, y + 95], radius=20, fill=AMBER_LIGHT, outline=AMBER, width=3)
        d.text((x + 28, y + 16), "2-HOLAT: QISMAN TO'LOV (500 000 berdi, 500 000 qarz)", font=F(26, True), fill=(180, 83, 9))
        d.text((x + 28, y + 54), "1-QADAM: Avval 1 oylik to'liq hisobni qarz qilib ochamiz!", font=F(25, True), fill=INK)

        d.text((x, y + 120), '1. Yangi chiqish vaqtini +1 oy qiling:', font=F(27, True), fill=INK)
        d.rounded_rectangle([x, y + 160, x + w, y + 238], radius=18, fill=WHITE, outline=(203, 213, 225), width=3)
        d.text((x + 24, y + 182), '22.12.2026 10:00', font=F(32, True), fill=INK)

        d.text((x, y + 262), "2. Summaga TO'LIQ OYLIK TARIFNI yozing (500 000 EMAS!):", font=F(26, True), fill=INDIGO)
        d.rounded_rectangle([x, y + 302, x + w, y + 386], radius=18, fill=INDIGO_LIGHT, outline=INDIGO, width=4)
        d.text((x + 24, y + 324), "1 000 000   (To'liq 1 oylik ijara haqi)", font=F(33, True), fill=INDIGO)

        # Checkbox OFF!
        d.text((x, y + 412), "3. MUHIM: Ptichkani OLIB TASHLANG!", font=F(28, True), fill=ROSE)
        d.rounded_rectangle([x, y + 452, x + w, y + 562], radius=18, fill=ROSE_LIGHT, outline=ROSE, width=4)
        d.rounded_rectangle([x + 24, y + 487, x + 64, y + 527], radius=8, fill=WHITE, outline=ROSE, width=4)
        d.text((x + 84, y + 472), "To'lov hozir qabul qilindi (O'CHIRILADI!)", font=F(28, True), fill=ROSE)
        d.text((x + 84, y + 512), "To'lov olinmadi (1 000 000 qarzdorlik sifatida saqlanadi)", font=F(24, True), fill=INK)

        button(d, [x, y + 600, x + w, y + 695], '1. Muddatni uzaytirishni saqlash', BLUE)

    modal_frame(base, 'Xona #209 Boshqaruvi', 'Sanjarbek Xudayberganov (Oylik: 1 000 000)', 'extend', content)
    # Pulsing ring on unchecked checkbox
    d = ImageDraw.Draw(base)
    p = (math.sin(t * 5) + 1) / 2
    r = 45 + p * 16
    cx, cy = 198, 1032
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=ROSE, width=8)

def scr_partial_step2(base, t):
    def content(d, x, y, w, h):
        d.rounded_rectangle([x, y, x + w, y + 95], radius=20, fill=EMERALD_LIGHT, outline=EMERALD, width=3)
        check_icon(d, x + 55, y + 47, 28, EMERALD)
        d.text((x + 105, y + 16), "2-QADAM: «TO'LOV QO'SHISH» BO'LIMIGA O'TING", font=F(27, True), fill=(6, 95, 70))
        d.text((x + 105, y + 54), "Endi mijoz bergan 500 000 so'mni kassaga kirim qilamiz", font=F(25, True), fill=INK)

        # Current status box showing 1 000 000 debt before payment
        d.rounded_rectangle([x, y + 120, x + w, y + 245], radius=18, fill=(248, 250, 252), outline=(203, 213, 225), width=2)
        d.text((x + 28, y + 138), "Jami hisob (3 oy):   3 000 000 so'm", font=F(28, True), fill=INK)
        d.text((x + 28, y + 182), "To'langan: 2 000 000   |   Joriy qarz: 1 000 000 so'm", font=F(28, True), fill=ROSE)

        # Payment amount input
        d.text((x, y + 272), "Hozir mijoz bergan summa (so'm):", font=F(28, True), fill=INK)
        d.rounded_rectangle([x, y + 314, x + w, y + 400], radius=18, fill=WHITE, outline=EMERALD, width=4)
        d.text((x + 24, y + 338), "500 000 so'm", font=F(36, True), fill=(6, 95, 70))

        # Payment method
        d.text((x, y + 425), "To'lov usulini tanlang:", font=F(27, True), fill=INK)
        methods = ['Naqd', 'Terminal', 'QR', 'Karta']
        bw = (w - 45) / 4
        for i, m in enumerate(methods):
            bx = x + i * (bw + 15)
            d.rounded_rectangle([bx, y + 468, bx + bw, y + 538], radius=16, fill=EMERALD if i == 0 else (241, 245, 249))
            tw = d.textlength(m, font=F(27, True))
            d.text((bx + bw / 2 - tw / 2, y + 488), m, font=F(27, True), fill=WHITE if i == 0 else INK)

        button(d, [x, y + 570, x + w, y + 660], "2. To'lovni qabul qilish (500 000 so'm)", EMERALD)

        # Result banner
        d.rounded_rectangle([x, y + 685, x + w, y + 815], radius=20, fill=INDIGO_LIGHT, outline=INDIGO, width=3)
        text_center(d, x + w / 2, y + 705, "NATIJA: Kassaga 500 000 so'm kirim bo'ldi,", F(28, True), INDIGO, w - 40)
        text_center(d, x + w / 2, y + 748, "Chiqish: 22.12.2026 | Qolgan QARZ: 500 000 so'm!", F(30, True), ROSE, w - 40)

    modal_frame(base, 'Xona #209 Boshqaruvi', 'Sanjarbek Xudayberganov (Oylik: 1 000 000)', 'payment', content)

def summary_card(base, t):
    d = ImageDraw.Draw(base)
    d.rounded_rectangle([70, 270, W - 70, 1410], radius=48, fill=WHITE, outline=(203, 213, 225), width=4)
    text_center(d, W / 2, 330, '3 TA OLTIN QOIDA', F(54, True), INDIGO)
    rules = [
        ("1. CHIQISH SANASI:", "Mijoz oldindan to'lasa, yangi 1 oyni to'lov kunidan emas, JORIY CHIQISH SANASIDAN boshlab +1 oy qo'shing (22.11 -> 22.12)."),
        ("2. OYLIK TARIF SUMMASI:", "«Muddatni uzaytirish»da har doim TO'LIQ 1 OYLIK TARIFNI (1 000 000 so'm) yozing. Yarim summani u yerga yozmang!"),
        ("3. QISMAN TO'LOV (QARZ):", "Mijoz pulning yarmini bersa: uzaytirishda «To'lov qabul qilindi» ptichkasini OLIB TASHLANG, so'ng bergan pulini «To'lov qo'shish»dan kiriting!"),
    ]
    for i, (head, body) in enumerate(rules):
        yy = 450 + i * 300
        d.rounded_rectangle([115, yy, W - 115, yy + 265], radius=28, fill=(248, 250, 252), outline=INDIGO if i < 2 else ROSE, width=3)
        check_icon(d, 170, yy + 52, 28, INDIGO if i < 2 else ROSE)
        d.text((220, yy + 32), head, font=F(34, True), fill=INDIGO if i < 2 else ROSE)
        lines = wrap(d, body, F(30, True), W - 290)
        for j, ln in enumerate(lines):
            d.text((145, yy + 92 + j * 42), ln, font=F(30), fill=INK)

SCENES = [
    (None, title_card, [
        "Assalomu alaykum, hurmatli adminlar!",
        "Ushbu video qo'llanmada oylik ijarachilar muddatini uzaytirish va to'lovlarni xatosiz kiritishni o'rganamiz.",
    ]),
    ('!', scr_wrong_extend, [
        "Avval ko'p uchrayotgan xatoni ko'rib chiqamiz.",
        "Mijozning oylik ijara narxi 1 million so'm, lekin u hozir faqat 500 ming so'm berdi.",
        "Agar Muddatni uzaytirishda sanani 1 oyga surib, summaga 500 ming yozsangiz — qolgan 500 ming so'm qarz tizimda ko'rinmay yo'qolib ketadi!",
    ]),
    ('1', scr_date_rule, [
        "Birinchi qoida: Chiqish sanasini to'g'ri belgilash.",
        "Masalan, mijozning muddati 22-noyabrda tugaydi, lekin u 16-noyabr kuni 6 kun oldin to'lov qildi.",
        "Yangi 1 oyni 16-noyabrdan emas, joriy chiqish sanasi — 22-noyabrdan boshlab 22-dekabrga uzaytiring. Shunda mijozning 6 kuni kuyib ketmaydi.",
    ]),
    ('2', scr_full_payment, [
        "Ikkinchi qoida: Mijoz 1 oylik pulni to'liq to'laganda.",
        "Yangi chiqish vaqtiga plyus 1 oy tanlang va uzaytirish summasiga to'liq 1 million so'm yozing.",
        "To'lov hozir qabul qilindi katakchasini belgilab, to'lov usulini tanlang va saqlang.",
    ]),
    ('3', scr_partial_step1, [
        "Uchinchi qoida: Mijoz 1 oyga uzaytirib, pulning yarmini — masalan 500 ming so'm berganda.",
        "Birinchi qadam: Muddatni uzaytirishda sanani 1 oyga suring va summaga baribir TO'LIQ 1 million so'm oylik tarifni yozing!",
        "To'lov hozir qabul qilindi katakchasidan ptichkani OLIB TASHLANG va saqlang. Shunda mijozga 1 million so'm qarz yoziladi.",
    ]),
    ('4', scr_partial_step2, [
        "Ikkinchi qadam: Darhol yonidagi To'lov qo'shish bo'limiga o'ting.",
        "Mijoz qo'lingizga bergan 500 ming so'mni va to'lov turini kiritib, To'lovni qabul qilish tugmasini bosing.",
        "Natijada kassaga 500 ming so'm kirim bo'ladi, mijozning qolgan 500 ming so'm qarzi esa tizimda aniq ko'rinib turadi!",
    ]),
    (None, summary_card, [
        "Ushbu 3 ta oltin qoidaga doimo amal qiling.",
        "Shunda kassa hisobotlari va ijarachilar qarzdorligi 100 foiz aniq yuritiladi. Ishingizga omad!",
    ]),
]

def cue_pcm_and_dur(idx):
    p = f'/tmp/admin_tts_cues/cue_{idx:02d}.wav'
    with open(p, 'rb') as fh:
        raw = fh.read()
    # Find 'data' chunk
    pos = raw.find(b'data')
    pcm = raw[pos + 8:] if pos != -1 else raw[44:]
    if len(pcm) % 2 == 1:
        pcm = pcm[:-1]
    pad_samples = int(0.40 * 24000)
    pcm_padded = pcm + (b'\x00\x00' * pad_samples)
    # Round to exact video frame boundary (1 frame at 25fps = 960 samples = 1920 bytes at 24kHz 16-bit mono)
    frame_bytes = int(24000 / FPS) * 2
    rem = len(pcm_padded) % frame_bytes
    if rem != 0:
        pcm_padded += b'\x00' * (frame_bytes - rem)
    dur = len(pcm_padded) / (24000 * 2)
    return pcm_padded, dur

def draw_badge(d, label):
    if not label:
        return
    d.ellipse([65, 95, 175, 205], fill=INDIGO if label != '!' else ROSE)
    text_center(d, 120, 122, label, F(56, True), WHITE, 180)

def draw_subtitle(base, text, alpha):
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    font = F(44, True)
    lines = wrap(d, text, font, W - 180)
    lh = font.size + 13
    boxh = len(lines) * lh + 54
    y0 = H - 200 - boxh
    d.rounded_rectangle([55, y0, W - 55, y0 + boxh], radius=32, fill=(15, 23, 42, int(232 * alpha)))
    y = y0 + 26
    for line in lines:
        tw = d.textlength(line, font=font)
        d.text(((W - tw) / 2, y), line, font=font, fill=(255, 255, 255, int(255 * alpha)))
        y += lh
    base.alpha_composite(layer)

def srt_time(s):
    ms = int(round(s * 1000))
    return f'{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}'

def main():
    import wave
    all_pcm = bytearray()
    cue_durs = {}
    c_idx = 1
    for label, drawer, cues in SCENES:
        for _ in cues:
            pcm_bytes, d_sec = cue_pcm_and_dur(c_idx)
            all_pcm.extend(pcm_bytes)
            cue_durs[c_idx] = d_sec
            c_idx += 1

    voice_wav = '/tmp/admin_voiceover_full.wav'
    with wave.open(voice_wav, 'wb') as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(24000)
        wf.writeframes(bytes(all_pcm))

    proc = subprocess.Popen([
        'ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
        '-i', voice_wav,
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k', '-ar', '24000',
        '-movflags', '+faststart', OUT,
    ], stdin=subprocess.PIPE)
    srt, clock, n = [], 0.0, 1
    for label, drawer, cues in SCENES:
        c_lens = [cue_durs[n + i] for i in range(len(cues))]
        scene_len = sum(c_lens)
        frames = int(round(scene_len * FPS))
        starts, acc = [], 0.0
        for cl in c_lens:
            starts.append(acc)
            acc += cl
        for c, st, cl in zip(cues, starts, c_lens):
            srt.append(f'{n}\n{srt_time(clock + st)} --> {srt_time(clock + st + cl - 0.1)}\n{c}\n')
            n += 1
        for f in range(frames):
            t = f / FPS
            base = Image.new('RGBA', (W, H), BG + (255,))
            drawer(base, t)
            draw_badge(ImageDraw.Draw(base), label)
            idx = max(i for i, st in enumerate(starts) if st <= t)
            local = t - starts[idx]
            a = min(1.0, local / 0.25)
            draw_subtitle(base, cues[idx], a)
            img = base.convert('RGB')
            fade = min(1.0, t / 0.3, (scene_len - t) / 0.3)
            if fade < 1:
                img = Image.blend(Image.new('RGB', (W, H), BG), img, max(0.0, fade))
            proc.stdin.write(img.tobytes())
        clock += frames / FPS
    proc.stdin.close()
    proc.wait()
    with open(SRT, 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(srt))
    print(f'done {clock:.1f}s')

if __name__ == '__main__':
    main()

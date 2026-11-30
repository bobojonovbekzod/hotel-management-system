"""Yangi tozalik xodimi uchun subtitrli video darslik (1080x1920, 25 fps).
Kadrlar PIL bilan chiziladi va ffmpeg'ga to'g'ridan-to'g'ri uzatiladi. Yonida .srt fayl ham yoziladi."""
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
AMBER = (245, 158, 11)
ROSE = (225, 29, 72)
BLUE = (37, 99, 235)
WHITE = (255, 255, 255)

# ---------- yordamchi chizish funksiyalari ----------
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

def camera_icon(d, cx, cy, s, color, lens=None):
    d.rounded_rectangle([cx - s, cy - s * 0.62, cx + s, cy + s * 0.72], radius=s * 0.25, fill=color)
    d.rounded_rectangle([cx - s * 0.4, cy - s * 0.85, cx + s * 0.4, cy - s * 0.5], radius=s * 0.12, fill=color)
    d.ellipse([cx - s * 0.45, cy - s * 0.38, cx + s * 0.45, cy + s * 0.52], fill=WHITE)
    d.ellipse([cx - s * 0.28, cy - s * 0.21, cx + s * 0.28, cy + s * 0.35], fill=lens or color)
    if lens:
        d.ellipse([cx - s * 0.45, cy - s * 0.38, cx + s * 0.45, cy + s * 0.52], outline=lens, width=max(3, int(s * 0.08)))

def check_icon(d, cx, cy, s, color, bg=WHITE):
    d.ellipse([cx - s, cy - s, cx + s, cy + s], fill=color)
    d.line([(cx - s * 0.45, cy + s * 0.02), (cx - s * 0.1, cy + s * 0.38), (cx + s * 0.5, cy - s * 0.35)], fill=bg, width=max(4, int(s * 0.2)), joint='curve')

def door_icon(d, cx, cy, s, color):
    d.rounded_rectangle([cx - s * 0.6, cy - s, cx + s * 0.6, cy + s], radius=s * 0.1, outline=color, width=int(s * 0.14))
    d.ellipse([cx + s * 0.22, cy - s * 0.05, cx + s * 0.4, cy + s * 0.13], fill=color)

def phone(base, content_fn, top=300):
    """Telefon ramkasi va ichidagi ekran. content_fn(draw, x0, y0, w, h) ekran ichini chizadi."""
    pw, ph = 640, 1060
    x0 = (W - pw) // 2
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle([x0 + 10, top + 24, x0 + pw + 10, top + ph + 24], radius=70, fill=(15, 23, 42, 70))
    shadow = shadow.filter(ImageFilter.GaussianBlur(24))
    base.alpha_composite(shadow)
    d = ImageDraw.Draw(base)
    d.rounded_rectangle([x0, top, x0 + pw, top + ph], radius=70, fill=INK)
    sx, sy, sw, sh = x0 + 22, top + 22, pw - 44, ph - 44
    d.rounded_rectangle([sx, sy, sx + sw, sy + sh], radius=52, fill=(248, 250, 252))
    d.rounded_rectangle([x0 + pw / 2 - 70, top + 34, x0 + pw / 2 + 70, top + 62], radius=14, fill=INK)
    # ilova sarlavhasi
    d.text((sx + 40, sy + 70), "Tozalik bo'limi", font=F(30, True), fill=MUTED)
    content_fn(d, sx, sy + 130, sw, sh - 130)
    return (sx, sy, sw, sh)

def button(d, box, label, fill, fg=WHITE, font=None, radius=28):
    font = font or F(34, True)
    d.rounded_rectangle(box, radius=radius, fill=fill)
    lines = label.split('\n')
    total = len(lines) * (font.size + 6)
    y = (box[1] + box[3]) / 2 - total / 2
    for line in lines:
        tw = d.textlength(line, font=font)
        d.text(((box[0] + box[2]) / 2 - tw / 2, y), line, font=font, fill=fg)
        y += font.size + 6

# ---------- sahnalar ----------
# Har sahna: ekranni chizadigan funksiya, ta'kidlanadigan joy (pulse halqa) va subtitrlar.
def scr_login(d, x, y, w, h):
    text_center(d, x + w / 2, y + 60, 'HotelBase', F(58, True), TEAL)
    for i, ph_ in enumerate(['Login', 'Parol']):
        by = y + 220 + i * 130
        d.rounded_rectangle([x + 50, by, x + w - 50, by + 96], radius=22, fill=WHITE, outline=(203, 213, 225), width=3)
        d.text((x + 80, by + 28), ph_, font=F(36), fill=MUTED)
    button(d, [x + 50, y + 500, x + w - 50, y + 600], 'Kirish', TEAL)

def scr_branch(d, x, y, w, h):
    d.rounded_rectangle([x + 40, y + 20, x + w - 40, y + 120], radius=24, fill=WHITE, outline=TEAL, width=4)
    d.text((x + 80, y + 52), 'Filialni tanlang...', font=F(36), fill=MUTED)
    d.polygon([(x + w - 110, y + 60), (x + w - 70, y + 60), (x + w - 90, y + 85)], fill=MUTED)
    for i, nm in enumerate(['Samarqand filiali', 'Buxoro filiali', 'Toshkent filiali']):
        by = y + 160 + i * 100
        d.rounded_rectangle([x + 40, by, x + w - 40, by + 84], radius=20, fill=TEAL_LIGHT if i == 0 else WHITE)
        d.text((x + 80, by + 24), nm, font=F(34, i == 0), fill=INK)

def scr_checkin(d, x, y, w, h, highlight='in'):
    bw = (w - 120) / 2
    for i, (lab, col) in enumerate([('Ishga keldim\n(Check-in)', TEAL), ('Ishdan ketdim\n(Check-out)', ROSE)]):
        bx = x + 40 + i * (bw + 40)
        d.rounded_rectangle([bx, y + 20, bx + bw, y + 300], radius=30, fill=WHITE, outline=col, width=4)
        if i == 0:
            camera_icon(d, bx + bw / 2, y + 110, 42, col)
        else:
            door_icon(d, bx + bw / 2, y + 110, 46, col)
        f = F(30, True)
        yy = y + 190
        for line in lab.split('\n'):
            tw = d.textlength(line, font=f)
            d.text((bx + bw / 2 - tw / 2, yy), line, font=f, fill=INK)
            yy += 38
    d.rounded_rectangle([x + 40, y + 350, x + w - 40, y + 560], radius=30, fill=(226, 232, 240))
    text_center(d, x + w / 2, y + 400, 'Smena faol emas' if highlight == 'in' else 'Smena faol', F(36, True), INK, w - 120)
    text_center(d, x + w / 2, y + 460, '"Ishga keldim" qilib smenani boshlang' if highlight == 'in' else 'Ish kuni oxirida "Ishdan ketdim" bosing', F(28), MUTED, w - 140)

def scr_rooms(d, x, y, w, h):
    d.text((x + 40, y + 10), 'Tozalanadigan xonalar', font=F(40, True), fill=INK)
    rooms = [('Xona #12', 'Mehmon chiqib ketdi'), ('Xona #7', "Oraliq tozalash topshirig'i"), ('Xona #21', 'Mehmon chiqib ketdi')]
    for i, (r, sub) in enumerate(rooms):
        by = y + 90 + i * 150
        d.rounded_rectangle([x + 40, by, x + w - 40, by + 128], radius=26, fill=WHITE, outline=TEAL if i == 0 else (226, 232, 240), width=4 if i == 0 else 2)
        d.text((x + 76, by + 24), r, font=F(40, True), fill=INK)
        d.text((x + 76, by + 78), sub, font=F(26), fill=MUTED)
        camera_icon(d, x + w - 110, by + 64, 26, TEAL)

def camera_screen(title, sub, clean):
    def fn(d, x, y, w, h):
        d.rectangle([x + 20, y - 70, x + w - 20, y - 10], fill=(248, 250, 252))
        d.rounded_rectangle([x + 20, y - 60, x + w - 20, y + 100], radius=24, fill=INK)
        text_center(d, x + w / 2, y - 38, title, F(32, True), WHITE, w - 80)
        text_center(d, x + w / 2, y + 10, sub, F(26), (203, 213, 225), w - 80)
        vy0, vy1 = y + 130, y + 610
        d.rounded_rectangle([x + 20, vy0, x + w - 20, vy1], radius=24, fill=(214, 223, 233) if clean else (190, 180, 165))
        # oddiy xona chizmasi: karavot va deraza
        d.rectangle([x + 330, vy0 + 70, x + 520, vy0 + 220], fill=(186, 230, 253), outline=WHITE, width=8)
        bed = [x + 70, vy0 + 270, x + 470, vy0 + 420]
        d.rounded_rectangle(bed, radius=20, fill=WHITE if clean else (226, 214, 196))
        d.rounded_rectangle([x + 90, vy0 + 240, x + 220, vy0 + 300], radius=18, fill=WHITE if clean else (214, 200, 180))
        if not clean:
            for k in range(5):
                d.line([(x + 120 + k * 70, vy0 + 310), (x + 160 + k * 70, vy0 + 380)], fill=(160, 140, 120), width=6)
            d.ellipse([x + 400, vy0 + 435, x + 450, vy0 + 465], fill=(150, 130, 110))
        else:
            check_icon(d, x + w - 90, vy0 + 70, 40, TEAL)
        for cx_, cy_ in [(x + 50, vy0 + 30), (x + w - 50, vy0 + 30), (x + 50, vy1 - 30), (x + w - 50, vy1 - 30)]:
            sx_ = 1 if cx_ < x + w / 2 else -1
            sy_ = 1 if cy_ < (vy0 + vy1) / 2 else -1
            d.line([(cx_, cy_), (cx_ + 50 * sx_, cy_)], fill=WHITE, width=6)
            d.line([(cx_, cy_), (cx_, cy_ + 50 * sy_)], fill=WHITE, width=6)
        d.ellipse([x + w / 2 - 60, vy1 + 50, x + w / 2 + 60, vy1 + 170], fill=WHITE, outline=INK, width=8)
    return fn

def scr_active(d, x, y, w, h):
    d.rounded_rectangle([x + 40, y + 10, x + w - 40, y + 520], radius=32, fill=WHITE, outline=AMBER, width=4)
    d.text((x + 80, y + 50), 'Jarayondagi ish', font=F(32, True), fill=(180, 83, 9))
    d.text((x + 80, y + 110), 'Xona #12', font=F(64, True), fill=INK)
    button(d, [x + 80, y + 240, x + w - 80, y + 340], 'Ishni yakunlash', TEAL)
    button(d, [x + 80, y + 370, x + w - 80, y + 460], 'Bekor qilish', (241, 245, 249), fg=ROSE, font=F(32, True))

def scr_checkout(d, x, y, w, h):
    scr_checkin(d, x, y, w, h, highlight='out')

def bullet_card(items, title, color=TEAL):
    def draw(base, t):
        d = ImageDraw.Draw(base)
        d.rounded_rectangle([80, 300, W - 80, 1380], radius=48, fill=WHITE)
        text_center(d, W / 2, 360, title, F(52, True), INK)
        shown = min(len(items), int(t / 0.9) + 1)
        for i, it in enumerate(items[:shown]):
            yy = 500 + i * 140
            check_icon(d, 180, yy + 30, 34, color)
            for j, line in enumerate(wrap(d, it, F(40), 700)):
                d.text((240, yy + j * 48), line, font=F(40), fill=INK)
    return draw

def title_card(base, t):
    d = ImageDraw.Draw(base)
    d.rounded_rectangle([80, 420, W - 80, 1300], radius=56, fill=TEAL)
    camera_icon(d, W / 2 - 110, 620, 70, WHITE, lens=TEAL)
    check_icon(d, W / 2 + 110, 620, 72, WHITE, bg=TEAL)
    text_center(d, W / 2, 780, 'Tozalik xodimi uchun', F(64, True), WHITE)
    text_center(d, W / 2, 870, 'qisqa darslik', F(64, True), WHITE)
    text_center(d, W / 2, 1010, 'Family Hotel · HotelBase', F(40), TEAL_LIGHT)
    text_center(d, W / 2, 1080, 'Telefoningizda 8 ta oddiy qadam', F(36), TEAL_LIGHT)

def flow_card(base, t):
    d = ImageDraw.Draw(base)
    text_center(d, W / 2, 300, 'Har kuni shu tartibda', F(56, True), INK)
    steps = [('Ishga keldim', TEAL), ('Rasm: oldin', BLUE), ('Tozalash', AMBER), ('Rasm: keyin', BLUE), ('Ishni yakunlash', TEAL), ('Ishdan ketdim', ROSE)]
    shown = min(len(steps), int(t / 0.7) + 1)
    for i, (s, c) in enumerate(steps[:shown]):
        yy = 440 + i * 150
        d.rounded_rectangle([200, yy, W - 200, yy + 110], radius=55, fill=c)
        text_center(d, W / 2, yy + 32, f'{i + 1}. {s}', F(42, True), WHITE)
        if i < len(steps) - 1:
            d.polygon([(W / 2 - 16, yy + 116), (W / 2 + 16, yy + 116), (W / 2, yy + 140)], fill=MUTED)

def phone_scene(fn, ring=None):
    """ring: telefon ekraniga nisbatan (x, y, r) — shu joy pulsatsiya qiluvchi halqa bilan ko'rsatiladi."""
    def draw(base, t):
        sx, sy, sw, sh = phone(base, fn)
        if ring:
            d = ImageDraw.Draw(base)
            rx, ry, rr = sx + ring[0], sy + ring[1], ring[2]
            p = (math.sin(t * 4) + 1) / 2
            r = rr + 10 + p * 18
            d.ellipse([rx - r, ry - r, rx + r, ry + r], outline=AMBER, width=8)
    return draw

SCENES = [
    (None, title_card, [
        "Assalomu alaykum! Family Hotel jamoasiga xush kelibsiz.",
        "Bu videoda tozalik ishini HotelBase orqali qanday qilishni ko'rasiz.",
    ]),
    ('1', phone_scene(scr_login, ring=(298, 680, 120)), [
        "Telefoningizda hotelbase.uz saytini oching.",
        "Login va parolni rahbaringiz beradi. Ularni hech kimga bermang.",
    ]),
    ('2', phone_scene(scr_branch, ring=(298, 190, 90)), [
        "O'zingiz ishlaydigan filialni tanlang.",
    ]),
    ('3', phone_scene(scr_checkin, ring=(165, 290, 120)), [
        "Ishga kelishingiz bilan \"Ishga keldim\" tugmasini bosing.",
        "Kamera ochiladi. O'zingizni rasmga oling. Smena shundan keyin boshlanadi.",
    ]),
    ('4', phone_scene(scr_rooms, ring=(486, 284, 50)), [
        "Tozalanishi kerak bo'lgan xonalar ro'yxatda ko'rinadi.",
        "Mehmon chiqib ketgan xona ro'yxatga o'zi tushadi.",
        "Ishni boshlash uchun xonani tanlang.",
    ]),
    ('5', phone_scene(camera_screen("Xonani tozalashni boshlash", "Xonaning tozalashdan oldingi holatini oling", False), ring=(298, 850, 80)), [
        "Tozalashdan OLDIN xonani rasmga oling.",
        "Rasm yorug' va aniq bo'lsin, butun xona ko'rinsin.",
    ]),
    ('6', bullet_card([
        "Choyshab va sochiqlarni almashtiring",
        "Chang va dog'larni arting",
        "Hammom va unitazni yuving",
        "Polni supuring va yuving",
        "Axlatni chiqaring",
        "Sovun, qog'oz va suvni to'ldiring",
    ], 'Xonani tozalang'), [
        "Endi xonani tozalang.",
        "Choyshab va sochiqlar, chang, hammom, pol va axlat.",
        "Oxirida sovun, qog'oz va suv borligini tekshiring.",
    ]),
    ('7', phone_scene(scr_active, ring=(298, 420, 130)), [
        "Tugatgach, \"Ishni yakunlash\" tugmasini bosing.",
    ]),
    ('7', phone_scene(camera_screen("Tozalashni yakunlash", "Tozalangan xonani rasmga oling", True), ring=(298, 850, 80)), [
        "Toza xonani rasmga oling.",
        "Shundan keyin xona mehmonlar uchun tayyor bo'ladi.",
    ]),
    ('!', bullet_card([
        "Bir vaqtda faqat bitta ish. Avvalgisini yakunlang",
        "Xato bossangiz \"Bekor qilish\" tugmasini bosing",
        "Koridor va ko'cha ham shunday: rasm, tozalash, rasm",
    ], 'Esda tuting', color=AMBER), [
        "Esda tuting: bir vaqtda faqat bitta ish boshlanadi.",
        "Xato bossangiz, \"Bekor qilish\" tugmasini bosing.",
        "Koridor va ko'chani tozalash ham xuddi shunday.",
    ]),
    ('8', phone_scene(scr_checkout, ring=(437, 290, 120)), [
        "Ish kuni tugaganda \"Ishdan ketdim\" tugmasini bosing va rasmga oling.",
    ]),
    (None, flow_card, [
        "Har kuni shu tartib. Savol bo'lsa, rahbaringizga murojaat qiling.",
        "Omad! Mehmonlarimiz toza xonani qadrlashadi.",
    ]),
]

def cue_len(text):
    return max(3.0, len(text.split()) * 0.42 + 1.4)

def draw_badge(d, label):
    if not label:
        return
    d.ellipse([70, 110, 190, 230], fill=TEAL if label != '!' else AMBER)
    text_center(d, 130, 140, label, F(60, True), WHITE, 200)

def draw_subtitle(base, text, alpha):
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    font = F(50, True)
    lines = wrap(d, text, font, W - 200)
    lh = font.size + 14
    boxh = len(lines) * lh + 60
    y0 = H - 230 - boxh
    d.rounded_rectangle([60, y0, W - 60, y0 + boxh], radius=34, fill=(15, 23, 42, int(225 * alpha)))
    y = y0 + 30
    for line in lines:
        tw = d.textlength(line, font=font)
        d.text(((W - tw) / 2, y), line, font=font, fill=(255, 255, 255, int(255 * alpha)))
        y += lh
    base.alpha_composite(layer)

def srt_time(s):
    ms = int(round(s * 1000))
    return f'{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}'

def main():
    proc = subprocess.Popen([
        'ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
        '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-shortest',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '64k',
        '-movflags', '+faststart', OUT,
    ], stdin=subprocess.PIPE)
    srt, clock, n = [], 0.0, 1
    for label, drawer, cues in SCENES:
        scene_len = sum(cue_len(c) for c in cues)
        frames = int(scene_len * FPS)
        starts, acc = [], 0.0
        for c in cues:
            starts.append(acc)
            acc += cue_len(c)
        for c, st in zip(cues, starts):
            srt.append(f'{n}\n{srt_time(clock + st)} --> {srt_time(clock + st + cue_len(c) - 0.1)}\n{c}\n')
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

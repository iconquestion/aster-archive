"""Build the two webfonts for level 19 from the pinned IM Fell English sources."""

from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from string import ascii_lowercase
from urllib.request import urlopen

from fontTools.ttLib import TTFont


UPSTREAM = (
    "https://raw.githubusercontent.com/google/fonts/"
    "8d618a0e96499047423510abb2c5ee9f475b987a/ofl/imfellenglish/"
)
OUTPUT = Path(__file__).resolve().parents[1] / "public" / "fonts" / "level-19"
FAMILY = "Aster Sonnet"
DISPLAY_LETTERS = "qblxpzonviwjdfkeyrmstaghcu"


def download(filename):
    with urlopen(UPSTREAM + filename, timeout=15) as response:
        return response.read()


def build_webfont(source, style):
    font = TTFont(BytesIO(source), recalcTimestamp=False)
    if style == "Regular":
        cmap = font.getBestCmap()
        substitutions = {
            ord(char): cmap[ord(display)]
            for char, display in zip(ascii_lowercase, DISPLAY_LETTERS, strict=True)
        }
        for table in font["cmap"].tables:
            if table.isUnicode():
                table.cmap.update(substitutions)

    full_name = f"{FAMILY} {style}"
    postscript_name = f"AsterSonnet-{style}"
    names = {
        1: FAMILY,
        3: f"{full_name} 3.00",
        4: full_name,
        6: postscript_name,
        16: FAMILY,
        18: full_name,
    }
    for record in font["name"].names:
        if record.nameID in names:
            record.string = names[record.nameID]

    font.flavor = "woff2"
    webfont = BytesIO()
    font.save(webfont)
    return webfont.getvalue()


def main():
    with ThreadPoolExecutor() as executor:
        roman, italic, license_text = executor.map(
            download, ("IMFeENrm28P.ttf", "IMFeENit28P.ttf", "OFL.txt")
        )

    fonts = {
        "roman.woff2": build_webfont(roman, "Regular"),
        "italic.woff2": build_webfont(italic, "Italic"),
    }
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for filename, data in fonts.items():
        (OUTPUT / filename).write_bytes(data)
    license_lines = [line.rstrip() for line in license_text.splitlines()]
    (OUTPUT / "OFL.txt").write_bytes(b"\n".join(license_lines) + b"\n")


if __name__ == "__main__":
    main()

"""Writes the PDFs whose one picture only a scanner's formats can hold: picture-ccitt.pdf,
picture-jbig2.pdf and picture-jpx.pdf, for pictures.test.ts. It needs Pillow with libtiff and
OpenJPEG; run it with `python3 make-pictures.py` when one of them is to change.

The page is 200 by 100 points and the picture covers it, 400 by 200 pixels: white, with a black box
from 80, 60 to 160, 120 (points 40, 30 to 80, 60 from the top left corner).

And scan-600.jpg.z and scan-max.jpg.z, two large colour scans as deflated JPEGs, because making them
takes a test two seconds: an A4 page at 600 dots an inch, and one just under 50 megapixels. A red
box goes from 1/10 to 2/10 of each side, with black lines to its right.

And progressive.jpg, a photo of 400 by 200 that comes in several passes, which the canvas cannot write.
"""

import io
import struct
import zlib
from pathlib import Path

from PIL import Image, ImageDraw

W, H = 400, 200
BOX = (80, 60, 159, 119)


def picture(mode, paper, ink):
    image = Image.new(mode, (W, H), paper)
    ImageDraw.Draw(image).rectangle(BOX, fill=ink)
    return image


def group4():
    """The rows as fax group 4, where a set pixel is black."""
    out = io.BytesIO()
    picture("1", 0, 1).save(out, "TIFF", compression="group4", tiffinfo={278: H})
    out.seek(0)
    tags = Image.open(out).tag_v2
    (start,), (size,) = tags[273], tags[279]
    return out.getvalue()[start : start + size]


def jbig2():
    """A page with one generic region, coded as fax group 4 (ITU-T T.88, 7.4.6)."""

    def segment(number, kind, data):
        return struct.pack(">IBBBI", number, kind, 0, 1, len(data)) + data

    page = struct.pack(">IIIIBH", W, H, 0, 0, 0, 0)
    region = struct.pack(">IIIIBB", W, H, 0, 0, 0, 1) + group4()
    return segment(0, 48, page) + segment(1, 38, region)


def jpx():
    out = io.BytesIO()
    picture("RGB", "white", "black").save(out, "JPEG2000")
    return out.getvalue()


def write(name, stream, entries):
    content = b"q 200 0 0 100 0 0 cm /P Do Q"
    image = f"/Type /XObject /Subtype /Image /Width {W} /Height {H} {entries}"
    bodies = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R "
        b"/Resources << /XObject << /P 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(content), content),
        b"<< %s /Length %d >>\nstream\n%s\nendstream" % (image.encode(), len(stream), stream),
    ]
    out, places = b"%PDF-1.7\n", []
    for number, body in enumerate(bodies, 1):
        places.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    table = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(bodies) + 1)
    out += b"".join(b"%010d 00000 n \n" % place for place in places)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(bodies) + 1, table)
    Path(__file__).with_name(name).write_bytes(out)


ONE_BIT = "/BitsPerComponent 1 /ColorSpace /DeviceGray"
FAX = f"/Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns {W} /Rows {H} >>"
write("picture-ccitt.pdf", group4(), f"{ONE_BIT} {FAX}")
write("picture-jbig2.pdf", jbig2(), f"{ONE_BIT} /Filter /JBIG2Decode")
write("picture-jpx.pdf", jpx(), "/Filter /JPXDecode")
picture("RGB", "white", "black").save(
    Path(__file__).with_name("progressive.jpg"), "JPEG", quality=80, progressive=True
)


def large(name, width, height):
    image = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(image)
    for i in range(10, 70):
        top = height * i // 80
        draw.rectangle((width // 3, top, width * 5 // 6, top + height // 160), fill="black")
    draw.rectangle((width // 10, height // 10, width // 5, height // 5), fill=(230, 20, 20))
    out = io.BytesIO()
    image.save(out, "JPEG", quality=80)
    Path(__file__).with_name(name).write_bytes(zlib.compress(out.getvalue(), 9))


large("scan-600.jpg.z", 4_960, 7_016)
large("scan-max.jpg.z", 5_940, 8_416)

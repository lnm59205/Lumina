from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import ImageReader
from PIL import Image,ImageDraw, ImageFont
from pypdf import PdfReader, PdfWriter
out=Path("tmp/pdfs")
out.mkdir(exist_ok=True,parents=True)
c=Canvas(str(out/"example.pdf"),pagesize=(600,740))
c.setFillColorRGB(.12,.28,.63)
c.rect(48,642,44,5,fill=1,stroke=0)
c.setFont('Helvetica-Bold',24)
c.drawString(48,598,'A day at the library')
c.setFont('Helvetica',16)
c.setFillColorRGB(.12,.18,.26)
for i,line in enumerate(['Hello, how are you?', 'This book is about the history of the city.', 'We read books every morning.']):
    c.drawString(48,545-32*i,line)
c.grid([48,255,440],[316,358,400])
c.drawString(62,374,"Books")
c.drawString(270,374,"12")
c.drawString(62,333,"Newspapers")
c.drawString(270,333,"8")
c.drawString(48,260,"E = mc²")
c.showPage()
for lines in [['A sunny morning','The weather is beautiful today.','We are walking in the park.'],['Thư viện thành phố','Tôi muốn đọc một cuốn sách.']]:
    im=Image.new('RGB',(1500,1850),'white')
    d=ImageDraw.Draw(im)
    font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',60)
    for i,t in enumerate(lines): d.text((125,180+150*i),t,font=font,fill='black')
    c.drawImage(ImageReader(im),0,0,width=600,height=740)
    c.showPage()
for i in range(4,10):
    c.setFont('Helvetica',20)
    c.drawString(40,550,'This is the last page.' if i==9 else 'Page '+str(i))
    c.showPage()
c.save()
r=PdfReader(out/'example.pdf')
assert len(r.pages)==9 and not r.pages[1].extract_text()
w=PdfWriter()
for i in [0,1,8]: w.add_page(r.pages[i])
w.write(out/'short.pdf')
print("sample ready")
w.encrypt("test-only")
w.write(out/"locked.pdf")

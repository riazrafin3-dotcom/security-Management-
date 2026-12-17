"""Archive dated links to official public publications; never invent a publication date."""
import datetime as dt, json, re, sys, subprocess, tempfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse, unquote
from urllib.request import Request, urlopen

SOURCES = [
    ("weather","বাংলাদেশ আবহাওয়া অধিদপ্তর — পূর্বাভাস","https://bmd.gov.bd/p/Weather-Forecast"),
    ("weather","বাংলাদেশ আবহাওয়া অধিদপ্তর — বিশেষ বুলেটিন","https://bmd.gov.bd/p/Special-Weather-Bulletin"),
    ("government","তথ্য অধিদফতর — তথ্যবিবরণী","https://pressinform.gov.bd/"),
    ("government","সরকারি গেজেট","https://dpp.gov.bd/bgpress/index.php/document/extraordinary_gazettes/index.html"),
    ("government","সরকারি গেজেট","https://dpp.gov.bd/bgpress/index.php/document/weekly_gazettes/index.html/publication_date/"),
]
OFFICIAL=("bmd.gov.bd","pressinform.gov.bd","pressinform.portal.gov.bd","dpp.gov.bd","bssnews.net")
BN=str.maketrans("০১২৩৪৫৬৭৮৯","0123456789")
MONTHS={"জানুয়ারি":1,"জানুয়ারি":1,"ফেব্রুয়ারি":2,"ফেব্রুয়ারি":2,"মার্চ":3,"এপ্রিল":4,"মে":5,"জুন":6,"জুলাই":7,"আগস্ট":8,"সেপ্টেম্বর":9,"অক্টোবর":10,"নভেম্বর":11,"ডিসেম্বর":12}
def is_official(url):
    parsed=urlparse(url)
    return parsed.scheme=="https" and any(parsed.hostname==d or (parsed.hostname or "").endswith("."+d) for d in OFFICIAL)
def valid_date(y,m,d):
    try:return dt.date(int(y),int(m),int(d)).isoformat()
    except ValueError:return None
def date_from_string(value):
    value=unquote(unquote(value)).translate(BN)
    p=re.search(r'(?<!\d)(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)',value)
    if p:return valid_date(*p.groups())
    p=re.search(r'(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})(?!\d)',value)
    if p:return valid_date(p.group(3),p.group(2),p.group(1))
    for month,n in MONTHS.items():
        p=re.search(r'(\d{1,2})[\s-]+'+month+r'[\s-]+(20\d{2})',value)
        if p:return valid_date(p.group(2),n,p.group(1))
    return None
class Links(HTMLParser):
    def __init__(self):
        super().__init__(); self.links=[]; self.current=None
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=="a" and a.get("href"):
            self.current=[a["href"],""]
        elif tag in ("iframe","embed","object") and (a.get("src") or a.get("data")):
            self.links.append((a.get("src") or a.get("data"),""))
    def handle_data(self,data):
        if self.current:self.current[1]+=data
    def handle_endtag(self,tag):
        if tag=="a" and self.current:
            self.links.append(tuple(self.current));self.current=None
def collect(category,label,source):
    request=Request(source,headers={"User-Agent":"Security Management public bulletin index (+official source links)"})
    with urlopen(request,timeout=20) as response:
        base=response.geturl()
        if not is_official(base):raise ValueError("Unexpected source domain")
        html=response.read(3000000).decode("utf-8","replace")
    parser=Links();parser.feed(html)
    found={}
    for href,text in parser.links:
        url=urljoin(base,href)
        if not is_official(url):continue
        path=urlparse(url).path
        if category=="weather":
            if not re.search(r"/file/20\d{2}/\d{1,2}/\d{1,2}/pdf/[^/]+\.pdf$",path,re.I):continue
            date=date_from_string(path)
        else:
            if "pressinform" in urlparse(url).hostname:
                if not ('/pages/all-notes/' in path and "তথ্যবিবরণী" in unquote(unquote(path))):continue
            elif not re.search(r'\.pdf$',path,re.I):continue
            date=date_from_string(path) or date_from_string(text)
        if not date:continue
        title=" ".join(text.split())
        if len(title)<8 or title.lower() in ("download","full screen"):title=label
        found[(date,url)]={"category":category,"title":title[:180],"url":url,**({"issuedDate":date,"special":"বিশেষ" in label} if category=="weather" else {})}
    return found

LABELS={"fog":"কুয়াশা","rainfall":"বৃষ্টিপাত","temperature":"তাপমাত্রা","cold wave":"শৈত্যপ্রবাহ","heat wave":"তাপপ্রবাহ","wind":"বাতাস","warning":"সতর্কতা"}
def concise_weather(label, sentence):
    text=" ".join(sentence.split()).strip()
    low=text.lower().rstrip(".")
    translations={
        "light to moderate fog may occur at places over the country during midnight to morning":"দেশের বিভিন্ন স্থানে মধ্যরাত থেকে সকাল পর্যন্ত হালকা থেকে মাঝারি কুয়াশা পড়তে পারে।",
        "moderate to thick fog may occur at places over the country during midnight to morning":"দেশের বিভিন্ন স্থানে মধ্যরাত থেকে সকাল পর্যন্ত মাঝারি থেকে ঘন কুয়াশা পড়তে পারে।",
        "weather may remain dry with temporary partly cloudy sky over the country":"দেশজুড়ে আবহাওয়া শুষ্ক থাকতে পারে, আকাশ সাময়িকভাবে আংশিক মেঘলা থাকতে পারে।",
        "night and day temperature may remain nearly unchanged over the country":"দেশজুড়ে রাত ও দিনের তাপমাত্রা প্রায় অপরিবর্তিত থাকতে পারে।",
        "night temperature may fall slightly and day temperature may remain nearly unchanged over the country":"দেশজুড়ে রাতের তাপমাত্রা সামান্য কমতে পারে এবং দিনের তাপমাত্রা প্রায় অপরিবর্তিত থাকতে পারে।"
    }
    translations.update({
        "moderate to thick fog may occur over the riverbasins & adjoining areas and light to moderate fog may occur elsewhere over the country during late night to morning":"শেষ রাত থেকে সকাল পর্যন্ত নদী অববাহিকা ও আশপাশে মাঝারি থেকে ঘন কুয়াশা, অন্যত্র হালকা থেকে মাঝারি কুয়াশা হতে পারে।",
        "moderate to thick fog may occur over the riverbasins & adjoining areas and light to moderate fog may occur elsewhere over the country during midnight to morning":"মধ্যরাত থেকে সকাল পর্যন্ত নদী অববাহিকা ও আশপাশে মাঝারি থেকে ঘন কুয়াশা, অন্যত্র হালকা থেকে মাঝারি কুয়াশা হতে পারে।",
        "night temperature may rise slightly over khulna, barishal & chattogram divisions and it may fall slightly elsewhere over the country. day temperature may rise slightly over khulna, barishal & chattogram divisions and it may fall slightly elsewhere over the country":"খুলনা, বরিশাল ও চট্টগ্রাম বিভাগে দিন-রাতের তাপমাত্রা সামান্য বাড়তে পারে; অন্যত্র সামান্য কমতে পারে।"
    })
    # Translate only exact known sentences; otherwise preserve the original in the archive.
    summary=translations.get(low)
    if summary is None:
        if not text or len(text)>380 or not re.search(r"[.!?]$",text):return None
        summary=text+" (মূল বুলেটিনের ভাষায়)"
    return {"label":LABELS[label.lower()],"text":summary}
def forecast_day_details(text, issued_date):
    headings=list(re.finditer(r"Day\s*[-–]?\s*([1-5])\s*\(\s*commencing\s+(\d{1,2}(?::\d\d)?)\s*(AM|PM)\s+of\s+(\d{1,2}[./-]\d{1,2}[./-]20\d{2})\s*\)\s*:?",text,re.I))
    out=[]
    for i,m in enumerate(headings):
        day=date_from_string(m.group(4))
        if not day or not issued_date or day<issued_date or (dt.date.fromisoformat(day)-dt.date.fromisoformat(issued_date)).days>5:continue
        body=text[m.end():headings[i+1].start() if i+1<len(headings) else len(text)]
        body=re.split(r"Dhaka Weather Information:|Outlook for next|Stations observation Data|Page\s*-\s*\d",body,maxsplit=1,flags=re.I)[0]
        tags=list(re.finditer(r"(?:^|\n|\s{2,})(Fog|Rainfall|Temperature|Cold Wave|Heat Wave|Wind|Warning)\s*:\s*",body,re.I))
        if not tags:tags=list(re.finditer(r"\b(Fog|Rainfall|Temperature|Cold Wave|Heat Wave|Wind|Warning)\s*:\s*",body,re.I))
        details=[]
        seen_labels=set()
        for j,tag in enumerate(tags):
            category=tag.group(1).lower()
            if category in seen_labels:break
            seen_labels.add(category)
            value=body[tag.end():tags[j+1].start() if j+1<len(tags) else len(body)]
            value=" ".join(value.split())
            # Do not discard time, place or severity qualifiers by truncating halfway through.
            detail=concise_weather(tag.group(1),value)
            if detail:details.append(detail)
        if details:
            period="শুরু "+m.group(2)+" "+m.group(3).upper()+" (পরবর্তী ২৪ ঘণ্টা)"
            out.append((day,period,details,m.group(2)+" "+m.group(3).upper()))
    return out
def extract_pdf(url):
    request=Request(url,headers={"User-Agent":"Security Management public bulletin index"})
    with urlopen(request,timeout=20) as response:
        if not is_official(response.geturl()):raise ValueError("Unexpected PDF host")
        data=response.read(12_000_001)
    if len(data)>12_000_000 or not data.startswith(b"%PDF"):raise ValueError("Invalid PDF")
    with tempfile.TemporaryDirectory() as directory:
        path=Path(directory)/"source.pdf"
        path.write_bytes(data)
        text=subprocess.run(["pdftotext","-layout",str(path),"-"],check=True,timeout=20,capture_output=True).stdout.decode("utf-8","replace")
    return text

def archive():
    entries={}
    successful=0
    for category,label,source in SOURCES:
        try:
            results=collect(category,label,source)
            print(source,len(results),"dated links")
            entries.update(results);successful+=1
        except Exception as error:print(source,type(error).__name__,str(error)[:180],file=sys.stderr)
    if not successful:raise SystemExit("All official sources unavailable")
    # A forecast's selected date is the dated validity period, not just the PDF upload day.
    for (issued,url),item in list(entries.items()):
        if item['category']!='weather' or item.get('special'):continue
        try:
            pdf=extract_pdf(url)
            for day,period,details,clock in forecast_day_details(pdf,issued):
                entries[(day,url)]={**item,'issuedDate':issued,'period':period,'details':details}
            print('Forecast details extracted:',url,sum(1 for (day,link),entry in entries.items() if link==url and entry.get('details')))
        except Exception as error:print('PDF summary unavailable',url,type(error).__name__,str(error)[:140],file=sys.stderr)
    for date in sorted({key[0] for key in entries}):
        target=Path("bulletins")/(date+".json");target.parent.mkdir(exist_ok=True)
        old=json.loads(target.read_text(encoding="utf-8")) if target.exists() else {"items":[]}
        merged={item["url"]:item for item in old["items"] if is_official(item["url"])}
        for (day,url),item in entries.items():
            if day!=date:continue
            # A transient extraction failure must not overwrite an earlier checked summary.
            if merged.get(url,{}).get("details") and not item.get("details"):continue
            merged[url]=item
        new={"date":date,"items":sorted(merged.values(),key=lambda item:(item["category"],item["url"]))}
        result=json.dumps(new,ensure_ascii=False,indent=2)+"\n"
        if not target.exists() or target.read_text(encoding="utf-8")!=result:target.write_text(result,encoding="utf-8")
if __name__=="__main__":archive()

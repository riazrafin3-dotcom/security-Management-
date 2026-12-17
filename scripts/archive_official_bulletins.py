"""Archive dated links to official public publications; never invent a publication date."""
import datetime as dt, json, re, sys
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
OFFICIAL=("bmd.gov.bd","pressinform.gov.bd","pressinform.portal.gov.bd","dpp.gov.bd")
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
        found[(date,url)]={"category":category,"title":title[:180],"url":url}
    return found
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
    for date in sorted({key[0] for key in entries}):
        target=Path("bulletins")/(date+".json");target.parent.mkdir(exist_ok=True)
        old=json.loads(target.read_text(encoding="utf-8")) if target.exists() else {"items":[]}
        merged={item["url"]:item for item in old["items"] if is_official(item["url"])}
        merged.update({url:item for (day,url),item in entries.items() if day==date})
        new={"date":date,"items":sorted(merged.values(),key=lambda item:(item["category"],item["url"]))}
        result=json.dumps(new,ensure_ascii=False,indent=2)+"\n"
        if not target.exists() or target.read_text(encoding="utf-8")!=result:target.write_text(result,encoding="utf-8")
if __name__=="__main__":archive()

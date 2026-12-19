"""Archive dated links to official public publications; never invent a publication date."""
import datetime as dt, json, re, sys, subprocess, tempfile
from html.parser import HTMLParser
from html import unescape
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

# These data are observations, never predicted daily maxima/minima.
STATION_NAMES={"Dhaka":"ঢাকা","Khulna":"খুলনা","Barishal":"বরিশাল","Chattogram":"চট্টগ্রাম","Tetulia":"তেঁতুলিয়া"}
STATION_NAMES.update({"Tangail":"টাঙ্গাইল","Faridpur":"ফরিদপুর","Madaripur":"মাদারীপুর","Gopalganj":"গোপালগঞ্জ","Nikli":"নিকলী","Aricha":"আরিচা","Narsingdi":"নরসিংদী","Narayanganj":"নারায়ণগঞ্জ","Rajshahi":"রাজশাহী","Ishurdi":"ঈশ্বরদী","Bogura":"বগুড়া","Badalgachhi":"বদলগাছী","Tarash":"তাড়াশ","Baghabari":"বাঘাবাড়ী","Rangpur":"রংপুর","Dinajpur":"দিনাজপুর","Sayedpur":"সৈয়দপুর","Rajarhat":"রাজারহাট","Dimla":"ডিমলা","Mymensingh":"ময়মনসিংহ","Netrokona":"নেত্রকোনা","Sylhet":"সিলেট","Srimangal":"শ্রীমঙ্গল","Rangamati":"রাঙামাটি","Cumilla":"কুমিল্লা","Chandpur":"চাঁদপুর","M[.]Court":"মাইজদী","Feni":"ফেনী","Cox[’']s\\s*Bazar":"কক্সবাজার","Sandwip":"সন্দ্বীপ","Sitakunda":"সীতাকুণ্ড","Hatiya":"হাতিয়া","Kutubdia":"কুতুবদিয়া","Teknaf":"টেকনাফ","Ambagan":"আমবাগান","Bandarban":"বান্দরবান","Ramgati":"রামগতি","Mongla":"মোংলা","Satkhira":"সাতক্ষীরা","Jashore":"যশোর","Chuadanga":"চুয়াডাঙ্গা","Kumarkhali":"কুমারখালী","Koyra":"কয়রা","Patuakhali":"পটুয়াখালী","Khepupara":"খেপুপাড়া","Bhola":"ভোলা"})
def extract_station_temperatures(text, issued, url):
    # Morning report's observation table explicitly labels yesterday's max and today's min.
    match=re.search(r"maximum\s+temperature\s+of\s+yesterday\s*,?\s*minimum\s+temperature\s+of\s+today",text,re.I)
    if not match:return []
    body=text[match.end():]
    body=re.split(r"Rain Category|Heat Wave|Page\s*-\s*2",body,maxsplit=1,flags=re.I)[0]
    max_values,min_values={},{}
    body=re.sub(r'Gopalgo\s+nj','Gopalganj',body,flags=re.I)
    body=re.sub(r'Bagh\s+abari','Baghabari',body,flags=re.I)
    for name,bn in STATION_NAMES.items():
        # A station name must be immediately followed by rainfall, max and min fields.
        found=re.search(r"\b"+name+r"\s+(?:\d+(?:\.\d+)?|Tr|Trace|N/A)\s+(\d{1,2}\.\d|N/A)\s+(\d{1,2}\.\d|N/A)(?![\d.])",body,re.I)
        if not found:continue
        for value,target in zip(found.groups(),(max_values,min_values)):
            if value!="N/A" and -20<=float(value)<=60:target[bn]=float(value)
    result=[]
    for kind,day,values in (("max",(dt.date.fromisoformat(issued)-dt.timedelta(days=1)).isoformat(),max_values),("min",issued,min_values)):
        if values:result.append((day,{"category":"temperature","kind":kind,"title":"বিএমডি স্টেশন পর্যবেক্ষণ","url":url+"#page=2","issuedDate":issued,"values":values}))
    return result

def collect_minimum():
    source="https://server6.bmd.gov.bd/p/Daily-Minimum-Temperature"
    request=Request(source,headers={"User-Agent":"Security Management public bulletin index"})
    with urlopen(request,timeout=20) as response:
        if not is_official(response.geturl()):raise ValueError("Unexpected source")
        html=response.read(2000000).decode("utf-8","replace")
    # Strip markup so separate superscript degree and numeric elements remain searchable.
    plain=" ".join(unescape(re.sub(r"<[^>]+>"," ",html)).split())
    found=re.search(r"Today\s*\((\d{1,2}[./-]\d{1,2}[./-]20\d{2})\)\s*(?:the\s+)?country(?:['’]s)?\s+lowest\s+minimum\s+temperature\s+is\s*([0-9]+(?:\.[0-9]+)?)\s*[°0º]?\s*C\s*recorded\s+at\s+([A-Za-z]+)",plain,re.I)
    if not found:return {}
    date=date_from_string(found.group(1));value=float(found.group(2));name=found.group(3).capitalize()
    if not date or not -20<=value<=60:return {}
    name=STATION_NAMES.get(name,name)
    return {(date,source):{"category":"temperature","kind":"nationalMin","title":"দেশের সর্বনিম্ন তাপমাত্রা","url":source,"issuedDate":date,"values":{name:value}}}

def collect_home_temperatures():
    source="https://server6.bmd.gov.bd/bn/"
    req=Request(source,headers={"User-Agent":"Security Management public bulletin index"})
    with urlopen(req,timeout=20) as response:
        if not is_official(response.geturl()):raise ValueError("Unexpected source")
        html=response.read(3000000).decode("utf-8","replace")
    html=re.sub(r"<(?:script|style)\b[^>]*>.*?</(?:script|style)>"," ",html,flags=re.I|re.S)
    plain=" ".join(unescape(re.sub(r"<[^>]+>"," ",html)).split()).translate(BN)
    date_match=re.search(r"(?:আজ|Today)\s*\((\d{1,2}[./-]\d{1,2}[./-]20\d{2})\)",plain,re.I)
    if not date_match:return {}
    date=date_from_string(date_match.group(1))
    if not date:return {}
    dhaka=re.search(r"(?:আজকের\s+অবস্থা|Today's Condition)\s*:\s*(?:ঢাকা|Dhaka)(.{0,1000}?)(?:বর্তমান\s+আবহাওয়া|Current Weather)",plain,re.I)
    if not dhaka:return {}
    number=r"(\d{1,2}(?:\.\d)?)\s*[°º]\s*C"
    vals=re.findall(number,dhaka.group(1),re.I)
    results={}
    def add(day,kind,value):
        value=float(value)
        if -20<=value<=60:
            url=source+"#"+kind
            results[(day,url)]={"category":"temperature","kind":kind,"title":"বিএমডি ঢাকা তাপমাত্রা","url":url,"issuedDate":date,"values":{"ঢাকা":value}}
    if len(vals)>=2 and float(vals[0])>=float(vals[1]):
        add(date,"max",vals[0]);add(date,"min",vals[1])
    forecast=re.search(r"(?:পরবর্তী\s*1\s*[-–]?\s*দিনের\s*আবহাওয়া[রয়]?\s*পূর্বাভাস|Next\s*1\s*[-–]?\s*Days?\s*Weather\s*Forecast).{0,200}?(\d{1,2}[./-]\d{1,2}[./-]20\d{2})(.{0,250})",plain,re.I)
    if forecast:
        day=date_from_string(forecast.group(1));values=re.findall(number,forecast.group(2),re.I)
        if day and dt.date.fromisoformat(day)==dt.date.fromisoformat(date)+dt.timedelta(days=1) and len(values)>=2 and float(values[0])>=float(values[1]):
            add(day,"forecastMax",values[0]);add(day,"forecastMin",values[1])
    return results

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
    try:entries.update(collect_home_temperatures())
    except Exception as error:print('Numeric home forecast unavailable',type(error).__name__,file=sys.stderr)
    try:entries.update(collect_minimum())
    except Exception as error:print("Minimum temperature source unavailable",type(error).__name__,file=sys.stderr)
    # A forecast's selected date is the dated validity period, not just the PDF upload day.
    for (issued,url),item in list(entries.items()):
        if item['category']!='weather' or item.get('special'):continue
        try:
            pdf=extract_pdf(url)
            for day,observation in extract_station_temperatures(pdf,issued,url):
                entries[(day,observation['url'])]=observation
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

def regional_feed(fetch,now):
    """Collect public headlines by region. Never receive device location."""
    import xml.etree.ElementTree as ET
    from email.utils import parsedate_to_datetime
    from urllib.parse import urlencode
    from concurrent.futures import ThreadPoolExecutor
    def collect_region(region):
        rows=[]
        try:
            params=urlencode(dict(q=region+' when:1d',hl='bn',gl='BD',ceid='BD:bn'))
            raw=fetch('https://news.google.com/rss/search?'+params)
            if b'<!DOCTYPE' in raw or b'<!ENTITY' in raw:return []
            for item in ET.fromstring(raw).findall('./channel/item'):
                try:
                    stamp=parsedate_to_datetime(item.findtext('pubDate'))
                    title=item.findtext('title').rsplit(' - ',1)[0].strip()
                    url=item.findtext('link')
                    source=item.findtext('source')
                    if not title or not source or not url.startswith('https://news.google.com/') or not 0<=(now-stamp).total_seconds()<86400:continue
                    rows.append([int(stamp.timestamp()),title[:180],source[:65],url])
                except Exception:continue
        except Exception as exc:print('Regional feed unavailable',type(exc).__name__)
        return rows
    path=Path('bulletins/regions.json')
    old=json.loads(path.read_text()).get('rows',[]) if path.exists() else []
    regions=['ঢাকা','সাভার OR আশুলিয়া OR ধামরাই','গাজীপুর OR নারায়ণগঞ্জ OR নরসিংদী','মিরপুর OR বনানী OR পূর্বাচল OR উত্তরা','চট্টগ্রাম OR কক্সবাজার OR কুমিল্লা','খুলনা OR যশোর','রাজশাহী OR বগুড়া','সিলেট OR মৌলভীবাজার','রংপুর OR দিনাজপুর','বরিশাল OR পটুয়াখালী','ময়মনসিংহ OR জামালপুর','বাংলাদেশ অগ্নিকাণ্ড OR অবরোধ OR সংঘর্ষ OR দুর্ঘটনা']
    with ThreadPoolExecutor(max_workers=2) as pool:
        groups=list(pool.map(collect_region,regions))
    unique={}
    for group in groups+[old]:
        for row in sorted(group,reverse=True):
            if 0<=now.timestamp()-row[0]<86400:unique.setdefault(row[1],row)
    print('Regional headlines',len(unique))
    if any(groups):
        path.write_text(json.dumps(dict(checked=int(now.timestamp()),rows=sorted(unique.values(),reverse=True)[:900]),ensure_ascii=False),encoding='utf8')

def home_updates():
    import xml.etree.ElementTree as ET
    from urllib.parse import urlencode
    from email.utils import parsedate_to_datetime
    from concurrent.futures import ThreadPoolExecutor
    now=dt.datetime.now(dt.timezone.utc)
    def fetch(url):
        req=Request(url,headers={'User-Agent':'SecurityManagementDashboard/1.0 (https://github.com/riazrafin3-dotcom/security-Management-)'})
        with urlopen(req,timeout=14) as r:return r.read(2500000)
    def wx(pair):
        try:
            data=json.loads(fetch('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=%s&lon=%s'%pair))
            out=[]
            for point in data['properties']['timeseries'][:16]:
                detail=point['data']['instant']['details']
                hour=point['data'].get('next_1_hours',{})
                out.append([point['time'],detail['air_temperature'],round(detail['wind_speed']*3.6),hour.get('summary',{}).get('symbol_code',''),hour.get('details',{}).get('precipitation_amount')])
            return out
        except Exception as e:
            print('Weather unavailable',type(e).__name__)
            return []
    def headlines(place, related=()):
        try:
            params=urlencode(dict(q=(place+' (আগুন OR অগ্নিকাণ্ড OR বিক্ষোভ OR অবরোধ OR সমাবেশ OR যানজট OR সংঘর্ষ OR মিছিল OR হরতাল OR দুর্ঘটনা OR কুয়াশা OR বিদ্যুৎ OR বিস্ফোরণ) when:1d' if place=='বাংলাদেশ' else '('+' OR '.join([place,*related])+') when:1d'),hl='bn',gl='BD',ceid='BD:bn'))
            raw=fetch('https://news.google.com/rss/search?'+params)
            if b'<!DOCTYPE' in raw or b'<!ENTITY' in raw:return []
            rows=[]
            for item in ET.fromstring(raw).findall('./channel/item'):
                try:
                    when=parsedate_to_datetime(item.findtext('pubDate'))
                    if not 0<=(now-when).total_seconds()<86400:continue
                    link=item.findtext('link')
                    if not link.startswith('https://news.google.com/'):continue
                    title=item.findtext('title').rsplit(' - ',1)[0]
                    if not re.search('আগুন|অগ্নি|বিক্ষোভ|অবরোধ|সমাবেশ|যানজট|সংঘর্ষ|মিছিল|হরতাল|দুর্ঘটনা|কু[য়য]াশা|বিদ্যুৎ|বিস্ফোরণ',title):continue
                    if place!='বাংলাদেশ' and not any(q in title for q in [place,*related]):continue
                    if any(row[1]==title[:160] for row in rows):continue
                    if place=='মিরপুর' and 'কুষ্টি' in title:continue
                    if not item.findtext('source'):continue
                    rows.append([int(when.timestamp()),title[:160],item.findtext('source')[:65],link])
                except Exception:continue
            return sorted(rows,reverse=True)[:(16 if place=='বাংলাদেশ' else 4)]
        except Exception as e:
            print('Headlines unavailable',type(e).__name__)
            return []
    # Nearby public forecast-grid points. Exact gate coordinates are not in this repository.
    forecast_config='duty-post-grid-v2'
    points=[(23.82,90.36),(23.84,90.32),(23.84,90.48),(23.80,90.40)]
    locations=[('মিরপুর',('পল্লবী',)),('সাভার',('বিরুলিয়া',)),('পূর্বাচল',('রূপগঞ্জ',)),('বনানী',()),('বাংলাদেশ',())]
    with ThreadPoolExecutor(max_workers=3) as pool:
        forecast=list(pool.map(wx,points))
        news=list(pool.map(lambda item:headlines(*item),locations))
    print('Home data',list(map(len,forecast)),list(map(len,news)))
    path=Path('bulletins/home.json')
    path.parent.mkdir(exist_ok=True)
    old=json.loads(path.read_text()) if path.exists() else {}
    checked=int(now.timestamp())
    old_weather=old.get('forecast') or []
    old_checked=old.get('weatherChecked') or []
    weather_checked=[]
    for i,rows in enumerate(forecast):
        fresh=checked if rows else 0
        if not rows and old.get('forecastConfig')==forecast_config and i<len(old_weather) and i<len(old_checked):
            last=old_checked[i]
            if isinstance(last,(int,float)) and 0<=checked-last<12*3600:
                forecast[i]=old_weather[i]
                fresh=last
        weather_checked.append(fresh)
    old_news=old.get('news') or []
    for i,rows in enumerate(news):
        if not rows and i<len(old_news): news[i]=[r for r in old_news[i] if 0<=checked-r[0]<86400]
    path.write_text(json.dumps(dict(checked=checked,forecast=forecast,news=news,forecastConfig=forecast_config,weatherChecked=weather_checked),ensure_ascii=False))

    # Fixed public town centres only. No per-user queries.
    centres=[["ঢাকা",23.73,90.41],["মিরপুর",23.81,90.37],["বনানী",23.79,90.4],["সাভার",23.86,90.26],["পূর্বাচল",23.84,90.51],["আশুলিয়া",23.89,90.32],["উত্তরা",23.87,90.4],["ধানমন্ডি",23.746,90.376],["গুলশান",23.79,90.416],["মোহাম্মদপুর",23.766,90.358],["বাড্ডা",23.78,90.43],["মতিঝিল",23.73,90.42],["রামপুরা",23.76,90.425],["তেজগাঁও",23.76,90.4],["যাত্রাবাড়ী",23.71,90.44],["কেরানীগঞ্জ",23.69,90.35],["টঙ্গী",23.9,90.41],["ধামরাই",23.92,90.21],["গাজীপুর",24,90.42],["নারায়ণগঞ্জ",23.62,90.5],["নরসিংদী",23.92,90.72],["মুন্সিগঞ্জ",23.54,90.53],["মানিকগঞ্জ",23.86,90],["টাঙ্গাইল",24.25,89.92],["কিশোরগঞ্জ",24.44,90.78],["ফরিদপুর",23.61,89.84],["রাজবাড়ী",23.76,89.65],["গোপালগঞ্জ",23.01,89.83],["মাদারীপুর",23.17,90.2],["শরীয়তপুর",23.22,90.35],["ময়মনসিংহ",24.75,90.41],["জামালপুর",24.92,89.95],["শেরপুর",25.02,90.02],["নেত্রকোনা",24.88,90.73],["চট্টগ্রাম",22.35,91.83],["কক্সবাজার",21.43,92],["কুমিল্লা",23.46,91.18],["ফেনী",23.01,91.4],["ব্রাহ্মণবাড়িয়া",23.96,91.11],["নোয়াখালী",22.87,91.1],["চাঁদপুর",23.23,90.67],["লক্ষ্মীপুর",22.94,90.83],["খাগড়াছড়ি",23.11,91.99],["বান্দরবান",22.2,92.22],["রাঙামাটি",22.65,92.18],["সিলেট",24.89,91.87],["সুনামগঞ্জ",25.07,91.4],["মৌলভীবাজার",24.48,91.77],["হবিগঞ্জ",24.37,91.42],["খুলনা",22.82,89.55],["যশোর",23.17,89.21],["সাতক্ষীরা",22.72,89.07],["বাগেরহাট",22.65,89.78],["নড়াইল",23.17,89.51],["মাগুরা",23.49,89.42],["ঝিনাইদহ",23.54,89.17],["কুষ্টিয়া",23.9,89.12],["চুয়াডাঙ্গা",23.64,88.84],["মেহেরপুর",23.76,88.63],["বরিশাল",22.7,90.37],["পটুয়াখালী",22.36,90.33],["পিরোজপুর",22.58,89.98],["ঝালকাঠি",22.64,90.2],["বরগুনা",22.16,90.12],["ভোলা",22.69,90.65],["রাজশাহী",24.37,88.6],["বগুড়া",24.85,89.37],["পাবনা",24,89.24],["সিরাজগঞ্জ",24.45,89.7],["নাটোর",24.41,88.99],["নওগাঁ",24.81,88.95],["চাঁপাইনবাবগঞ্জ",24.6,88.28],["জয়পুরহাট",25.1,89.02],["রংপুর",25.75,89.25],["দিনাজপুর",25.63,88.64],["নীলফামারী",25.93,88.86],["পঞ্চগড়",26.34,88.56],["ঠাকুরগাঁও",26.03,88.47],["লালমনিরহাট",25.91,89.45],["কুড়িগ্রাম",25.81,89.64],["গাইবান্ধা",25.33,89.54]]
    try:
        import time
        def centre_weather(point):
            time.sleep(.35)
            return wx(tuple(point[1:]))
        dest=Path('bulletins/centres.json')
        previous=json.loads(dest.read_text()) if dest.exists() else {}
        with ThreadPoolExecutor(max_workers=3) as pool:
            values=list(pool.map(centre_weather,centres))
        combined={point[0]:rows or previous.get(point[0],[]) for point,rows in zip(centres,values)}
        dest.write_text(json.dumps(combined,ensure_ascii=False,separators=(',',':')),encoding='utf8')
        print('Forecast centres',sum(bool(v) for v in values))
    except Exception as exc:print('Regional forecast unavailable',type(exc).__name__)
    try:regional_feed(fetch,now)
    except Exception as exc:print('Regional collection failed',type(exc).__name__)

if __name__=="__main__":
    try:home_updates()
    except Exception as error:print("Home update failed",type(error).__name__)
    archive()


#!/usr/bin/env python3
"""Apply only the two new Security Management rule branches.
Run in the project owner's authorized Google Cloud Shell.
No user data, passwords, or tokens are exported or displayed.
"""
import datetime, json, os, pathlib, subprocess, sys, urllib.error, urllib.request
DATABASE = "https://security-management-183de-default-rtdb.firebaseio.com"
RULES_URL = DATABASE + "/.settings/rules.json"
ADDITIONS = json.loads("{\"shaktiUsageV1\":{\".read\":\"auth != null && auth.uid === '8ejUH44XSSUcbti0WPJ3NdWdTRC3'\",\".write\":\"auth != null && auth.uid === '8ejUH44XSSUcbti0WPJ3NdWdTRC3'\",\"enabled\":{\".read\":\"(auth != null && auth.uid === '8ejUH44XSSUcbti0WPJ3NdWdTRC3') || (auth != null && root.child('securityAccessV2/accounts').child(auth.uid).child('active').val() === true)\",\".validate\":\"newData.isBoolean()\"},\"days\":{\"$month\":{\"$date\":{\"$uid\":{\"$session\":{\".write\":\"auth != null && root.child('securityAccessV2/accounts').child(auth.uid).child('active').val() === true && auth.uid === $uid && root.child('shaktiUsageV1/enabled').val() === true && ($month.matches(/^[0-9]{4}-[0-9]{2}$/)) && ($date.matches(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)) && ($session.matches(/^[A-Za-z0-9-]{1,64}$/)) && newData.exists() && newData.child('ein').val() === root.child('securityAccessV2/accounts').child(auth.uid).child('ein').val() && newData.child('role').val() === root.child('securityAccessV2/accounts').child(auth.uid).child('role').val()\",\".validate\":\"newData.hasChildren(['ein','role','opens','bytes','measured','updatedAt'])\",\"ein\":{\".validate\":\"newData.isString() && newData.val().matches(/^[0-9]{1,20}$/)\"},\"role\":{\".validate\":\"newData.val() === 'employee' || newData.val() === 'supervisor' || newData.val() === 'admin'\"},\"opens\":{\".validate\":\"newData.isNumber() && (newData.val() === 0 || newData.val() === 1)\"},\"bytes\":{\".validate\":\"newData.isNumber() && newData.val() >= 0 && newData.val() <= 10000000000\"},\"measured\":{\".validate\":\"newData.isBoolean()\"},\"updatedAt\":{\".validate\":\"newData.isNumber() && newData.val() <= now && newData.val() >= now - 60000\"},\"menus\":{\"$menu\":{\".validate\":\"$menu.matches(/^(dashboard|adminPending|duties|publishedChart|empPortal|leaves|uniforms|stock|dailyOffdayAdmin|empStatus|monthlyReport|streakMonitor|whatsappNumbers|adminSecurity|rvOut|rvEval|threeReports|demandsSection|ppSection|usageMonitor|notifications|home|overtime|duty|chart|leave|uniform|demand|deposit|profile|setup)$/) && newData.isNumber() && newData.val() >= 0 && newData.val() <= 100000\"}},\"$other\":{\".validate\":\"false\"}}}}}},\"quota\":{\"$month\":{\".validate\":\"$month.matches(/^[0-9]{4}-[0-9]{2}$/) && newData.hasChildren(['gb','at'])\",\"gb\":{\".validate\":\"newData.isNumber() && newData.val() >= 0 && newData.val() <= 100000\"},\"at\":{\".validate\":\"newData.isNumber() && newData.val() <= now && newData.val() >= now - 60000\"},\"$other\":{\".validate\":\"false\"}}}},\"shaktiDelegationsV1\":{\".read\":\"auth != null && auth.uid === '8ejUH44XSSUcbti0WPJ3NdWdTRC3'\",\".write\":\"auth != null && auth.uid === '8ejUH44XSSUcbti0WPJ3NdWdTRC3'\",\"requests\":{\"$uid\":{\"$id\":{\".write\":\"auth != null && auth.uid === $uid && root.child('securityAccessV2/accounts').child(auth.uid).child('active').val() === true && root.child('securityAccessV2/accounts').child(auth.uid).child('role').val() === 'supervisor' && root.child('shakti_erp_db/backdatePermissions').child(root.child('securityAccessV2/accounts').child(auth.uid).child('ein').val()).child('active').val() === true && newData.child('actor').val() === root.child('securityAccessV2/accounts').child(auth.uid).child('ein').val() && !data.exists() && newData.exists() && !newData.hasChild('state') && !newData.hasChild('decided') && !newData.hasChild('note') && ((newData.child('kind').val() === 'stockEdit' && root.child('shakti_erp_db/backdatePermissions').child(root.child('securityAccessV2/accounts').child(auth.uid).child('ein').val()).child('stockEdit').val() === true) || (newData.child('kind').val() === 'residence' && root.child('shakti_erp_db/backdatePermissions').child(root.child('securityAccessV2/accounts').child(auth.uid).child('ein').val()).child('residence').val() === true && root.child('securityAccessV2/operations/views/assignments').child(newData.child('actor').val()).child(newData.child('worker').val()).val() === true && newData.child('worker').val() !== newData.child('actor').val()))\",\".validate\":\"newData.hasChildren(['kind','actor','created','reason']) && ((newData.child('kind').val() === 'stockEdit' && newData.hasChildren(['recordId','oldQty','newQty','photo']) && !newData.hasChild('worker') && !newData.hasChild('start') && !newData.hasChild('end')) || (newData.child('kind').val() === 'residence' && newData.hasChildren(['worker','start','end']) && newData.child('end').val() > newData.child('start').val() && !newData.hasChild('recordId') && !newData.hasChild('photo') && !newData.hasChild('newQty') && !newData.hasChild('oldQty')))\",\"kind\":{\".validate\":\"newData.val() === 'stockEdit' || newData.val() === 'residence'\"},\"actor\":{\".validate\":\"newData.isString() && newData.val().matches(/^[0-9]{1,20}$/)\"},\"created\":{\".validate\":\"(auth != null && auth.uid === '8ejUH44XSSUcbti0WPJ3NdWdTRC3') || (newData.isNumber() && newData.val() <= now && newData.val() >= now - 60000)\"},\"reason\":{\".validate\":\"newData.isString() && newData.val().length > 0 && newData.val().length <= 1000\"},\"recordId\":{\".validate\":\"newData.isString() && newData.val().matches(/^[0-9]{1,30}$/)\"},\"oldQty\":{\".validate\":\"newData.isNumber() && newData.val() >= 0 && newData.val() <= 1000000\"},\"newQty\":{\".validate\":\"newData.isNumber() && newData.val() >= 1 && newData.val() <= 1000000\"},\"photo\":{\".validate\":\"newData.isString() && newData.val().length <= 350000 && (newData.val() === '' || newData.val().matches(/^data:image\\\\/jpeg;base64,[A-Za-z0-9+\\\\/=]+$/))\"},\"worker\":{\".validate\":\"newData.isString() && newData.val().matches(/^[0-9]{1,20}$/)\"},\"start\":{\".validate\":\"newData.isNumber() && newData.val() > 0\"},\"end\":{\".validate\":\"newData.isNumber() && newData.val() < 253402300800000\"},\"state\":{\".validate\":\"auth != null && auth.uid === '8ejUH44XSSUcbti0WPJ3NdWdTRC3' && (newData.val() === 'Approved' || newData.val() === 'Rejected')\"},\"decided\":{\".validate\":\"auth != null && auth.uid === '8ejUH44XSSUcbti0WPJ3NdWdTRC3' && newData.isNumber()\"},\"note\":{\".validate\":\"auth != null && auth.uid === '8ejUH44XSSUcbti0WPJ3NdWdTRC3' && newData.isString() && newData.val().length <= 1000\"},\"$other\":{\".validate\":\"false\"}}}}}}")
EXPECTED_ADMIN = "8ejUH44XSSUcbti0WPJ3NdWdTRC3"

def request(url, method="GET", value=None):
    # OAuth token stays inside the user's own shell and is sent only to this DB.
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    payload = None if value is None else json.dumps(value, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=payload, method=method, headers={
        "Authorization": "Bearer " + token, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=45) as res:
        return json.loads(res.read().decode("utf-8"))

def write_private(path, value):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(value, f, ensure_ascii=False, indent=2)
        f.write("\n")

def main():
    old = request(RULES_URL)
    if not isinstance(old, dict) or not isinstance(old.get("rules"), dict):
        raise RuntimeError("Existing rules could not be verified. Nothing was changed.")
    for key in (".read", ".write"):
        statement = old["rules"].get(key)
        if not isinstance(statement, str) or EXPECTED_ADMIN not in statement or "auth.uid" not in statement:
            raise RuntimeError("Existing admin rules differ from the expected project. Stopped.")
    candidate = json.loads(json.dumps(old))
    for key, value in ADDITIONS.items():
        if key in candidate["rules"] and candidate["rules"][key] != value:
            raise RuntimeError("Rule branch already exists with different contents: " + key + ". Stopped.")
        candidate["rules"][key] = value
    for key, value in old["rules"].items():
        if candidate["rules"][key] != value:
            raise RuntimeError("Existing rule change detected. Stopped.")
    backup_dir = pathlib.Path.home() / "security-management-rule-backups"
    backup_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    backup = backup_dir / ("rules-before-" + stamp + ".json")
    write_private(str(backup), old)
    write_private(str(backup_dir / ("rules-candidate-" + stamp + ".json")), candidate)
    print("Rules backup saved:", backup, flush=True)
    if candidate != old:
        if request(RULES_URL) != old:
            raise RuntimeError("Rules changed during preparation. Stopped; rerun when no one else is editing.")
        request(RULES_URL, "PUT", candidate)
    published = request(RULES_URL)
    if published != candidate:
        raise RuntimeError("Published rules did not match the candidate. Review backup; no usage setting changed.")
    print("VERIFIED: both new rule branches published; all existing rules preserved.", flush=True)
    request(DATABASE + "/shaktiUsageV1/enabled.json", "PUT", True)
    if request(DATABASE + "/shaktiUsageV1/enabled.json") is not True:
        raise RuntimeError("Rules published, but data collection setting could not be verified.")
    print("SUCCESS: data usage collection enabled. Stock editing and residence delegation rules published.", flush=True)

if __name__ == "__main__":
    try:
        main()
    except urllib.error.HTTPError as e:
        # Only report status; never print an access token, URL query or response data.
        print("STOP: Firebase returned HTTP", e.code, "- check Cloud Shell authorization and the project permissions.", file=sys.stderr)
        sys.exit(1)
    except Exception as e:
        print("STOP:", str(e) if isinstance(e, RuntimeError) else type(e).__name__, file=sys.stderr)
        sys.exit(1)

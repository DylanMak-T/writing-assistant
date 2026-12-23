"""Verify the actual saved chapter revisions and adoption across a process kill."""
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import sys
import time

import httpx
from docx import Document
from personal import make_app, prepare
from app.access import COOKIE


def wait(api, path, predicate):
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        view = api.get(path+"/chapters").raise_for_status().json()
        if predicate(view):
            return view
        time.sleep(.025)
    raise TimeoutError


def generate(api, nonce):
    report = api.post("reports",json={"description":nonce}).raise_for_status().json()
    path = "reports/"+report["id"]
    result = api.post(path+"/generate",json={"version":0,"facts":report["facts"],"mode":"mock",
                                            "updated_at":report["updated_at"]})
    if "event: done" not in result.raise_for_status().text:
        raise ValueError
    api.post(path+"/confirm",json={"version":1}).raise_for_status()
    api.post(path+"/chapters/generate",json={"version":1}).raise_for_status()
    return report, path


def write(api, directory, nonce):
    cfg = prepare(directory)
    api.post("auth/login",json={"code":cfg["LOGIN_CODE"]}).raise_for_status()
    draft = api.post("reports",json={"description":"校对草稿"}).raise_for_status().json()
    api.put("reports/"+draft["id"]+"/facts",json={"version":0,"updated_at":draft["updated_at"],
            "facts":{**draft["facts"],"name":nonce}}).raise_for_status()
    # Keep a completed download as well as the chapter-4 interruption probe.
    _, first = generate(api, "标题：重启试验文稿，篇幅："+nonce+"。")
    ready = wait(api, first, lambda v:v["progress"]["completed"]==9)
    texts = [s["text"] for s in ready["chapters"][8]["draft"]["content"]]
    texts[0] += "手工保存标记" + nonce
    api.put(first+"/chapters/9",json={"version":1,"revision":1,"texts":texts}).raise_for_status()
    data = api.post(first+"/exports",json={"version":1, "revisions":[1]*8+[2]}).raise_for_status().json()
    href = first+"/exports/"+data["id"]+"/download"
    blob = api.get(href).raise_for_status().content
    report, path = generate(api, nonce)
    api.put(path+"/position",json={"version":1,"page":"chapter","chapter":4}).raise_for_status()
    wait(api,path,lambda v:v["progress"]["completed"]>=1)
    api.post(path+"/chapters/1/adopt",json={"version":1,"revision":1,"method":"confirm"}).raise_for_status()
    view = wait(api,path,lambda v:v["progress"]["current"]==4)
    snapshot = {"href":href,"digest":sha256(blob).hexdigest(),
                "session":api.cookies.get(COOKIE),"saved":view["chapters"][:3],
                "draft":draft["id"], "first":first}
    (directory/"probe.json").write_text(json.dumps(snapshot))
    print(report["id"])


def read(api, directory, rid):
    probe = json.loads((directory/"probe.json").read_text())
    api.cookies.set(COOKIE,probe["session"],domain="127.0.0.1",path="/api/v1")
    if not api.get("auth/me").raise_for_status().json()["authenticated"]:
        raise ValueError
    location = api.get("resume").raise_for_status().json()["position"]
    if location["report_id"] != rid or location["chapter"] != 4:
        raise ValueError
    blob = api.get(probe["href"]).raise_for_status().content
    if sha256(blob).hexdigest() != probe["digest"]:
        raise ValueError
    saved_doc = Document(BytesIO(blob))
    if sum(p.style.name=="Heading 1" for p in saved_doc.paragraphs) != 9:
        raise ValueError
    path = "reports/"+rid
    report = api.get(path).raise_for_status().json()
    nonce = report["description"]
    draft = api.get("reports/"+probe["draft"]).raise_for_status().json()
    versions = api.get(probe["first"]+"/chapters/9/versions").raise_for_status().json()
    if (draft["name"] != nonce or len(versions)!=2 or not versions[0]["edited"]
            or not versions[0]["content"][0]["text"].endswith("手工保存标记"+nonce)
            or not any(p.text.endswith("手工保存标记"+nonce) for p in saved_doc.paragraphs)):
        raise ValueError
    view = api.get(path+"/chapters").raise_for_status().json()
    if (view["job"]["state"]!="interrupted" or not report["confirmed_at"]
            or view["progress"]["adopted"]!=1 or view["chapters"][:3]!=probe["saved"]):
        raise ValueError
    start = api.post(path+"/chapters/resume",json={"version":1}).raise_for_status().json()
    missing = [c["number"] for c in view["chapters"] if c["state"]!="completed"]
    if start["numbers"]!=missing:
        raise ValueError
    final = wait(api,path,lambda v:v["progress"]["completed"]==9)
    if final["chapters"][:3]!=probe["saved"] or final["progress"]["adopted"]!=1:
        raise ValueError
    if report["description"] not in saved_doc.paragraphs[1].text:
        raise ValueError
    print(report["description"])


if __name__=="__main__":
    os.umask(0o077)
    try:
        directory = Path(os.environ["RESTART_CHECK_DIR"])
        cfg = prepare(directory)
        if sys.argv[1] == "serve":
            import uvicorn
            uvicorn.run(make_app(directory, cfg), host="127.0.0.1", port=18761,
                        access_log=False, proxy_headers=False)
            sys.exit(0)
        with httpx.Client(base_url="http://127.0.0.1:18761/api/v1/",trust_env=False,
                          headers={"x-proxy-secret":cfg["PROXY_SHARED_SECRET"]}) as api:
            fn = {"read":read,"write":write}[sys.argv[1]]
            fn(api,directory,sys.argv[2])
    except Exception as exc:
        sys.exit(f"章节重启验证失败（{type(exc).__name__}）")

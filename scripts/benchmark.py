"""Sequential latency benchmark for the busiest read endpoints. Usage: API_BASE=http://localhost:8000/api/v1 python scripts/benchmark.py"""
import statistics, time, httpx
import os
B = os.environ.get("API_BASE", "http://localhost:8000/api/v1")
def tok(e):
    return {"Authorization": "Bearer " + httpx.post(B + "/auth/login", json={"email": e, "password": "Password123"}).json()["access_token"]}
cases = [
    ("GET /requests (admin, page 1)", "admin@example.com", "/requests", {}),
    ("GET /requests (IT agent, breached filter)", "it.agent@example.com", "/requests", {"breached": "true"}),
    ("GET /requests (search 'test 1999')", "admin@example.com", "/requests", {"q": "test 1999"}),
    ("GET /requests (sort by priority)", "admin@example.com", "/requests", {"sort": "-priority"}),
    ("GET /dashboard (admin, all 20k)", "admin@example.com", "/dashboard", {}),
    ("GET /dashboard (IT manager)", "it.manager@example.com", "/dashboard", {}),
]
print(f"{'endpoint':45} {'p50 ms':>8} {'p95 ms':>8}  n=30")
with httpx.Client(timeout=30) as c:
    for name, who, path, q in cases:
        h = tok(who); ts = []
        for i in range(33):
            t = time.perf_counter(); r = c.get(B + path, params=q, headers=h); ts.append((time.perf_counter() - t) * 1000)
            assert r.status_code == 200, r.text
        ts = sorted(ts[3:])
        print(f"{name:45} {statistics.median(ts):8.1f} {ts[int(len(ts)*0.95)-1]:8.1f}")

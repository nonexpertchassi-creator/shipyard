# GitHub에 올리기

이 세션의 GitHub 토큰이 만료돼서 자동 푸시를 못 했다. 아래 3줄이면 끝난다.

```bash
# 압축 푼 폴더에서 (git 커밋은 이미 되어 있음)
gh repo create shipyard --public --source=. --push
```

`gh`가 없으면:

```bash
git remote add origin https://github.com/<본인아이디>/shipyard.git
git push -u origin main
```

## GitHub Pages 켜기

`.github/workflows/pages.yml`이 이미 들어있다. 푸시 후:

1. 저장소 → **Settings → Pages**
2. **Source**를 `GitHub Actions`로 변경
3. 끝. 몇 분 뒤 `https://<본인아이디>.github.io/shipyard/` 가 살아난다.

> 워크플로 파일을 푸시하려면 토큰에 `workflow` 스코프가 필요하다.
> `gh auth login`으로 로그인했으면 자동으로 있다. PAT를 쓴다면 체크했는지 확인.

## 로컬에서 바로 보기

```bash
cd shipyard
python3 -m http.server 8000
# → http://localhost:8000
```

`file://`로 열면 ES 모듈이 CORS 때문에 막힌다. 반드시 서버로 띄울 것.

# The backend, as a container. Build from the backend folder:  docker build -t pestcontrol-backend backend
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1

# A normal user with no shell and no password: if anything in the app is ever compromised, it is not root.
RUN useradd --system --uid 10001 --home-dir /app --shell /usr/sbin/nologin appuser

WORKDIR /app
# constraints.txt pins every library to the exact version the tests ran against.
COPY requirements-prod.txt constraints.txt ./
RUN pip install -r requirements-prod.txt -c constraints.txt

COPY app ./app
COPY migrations ./migrations
COPY alembic.ini .

# Photos are kept here. In production mount a persistent volume at /data/uploads (see docs/deployment.md).
RUN mkdir -p /data/uploads && chown -R appuser /data
ENV UPLOAD_DIR=/data/uploads

USER appuser
EXPOSE 8000

# "Is the process up?" Readiness (is the database reachable?) is GET /ready, for the platform to check.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4).status == 200 else 1)"

# --no-server-header: do not announce the server software in every answer.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-server-header"]

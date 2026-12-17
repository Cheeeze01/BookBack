FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app
COPY requirements-lock.txt ./
RUN pip install --no-cache-dir -r requirements-lock.txt
COPY server ./server
COPY web ./web
COPY data ./data
COPY downloads ./downloads
ENV STARBOOK_DATA_DIR=/data AI_MODE=demo AI_PROVIDER=gemini ENABLE_TEST_ACCOUNTS=0 COOKIE_SECURE=1
RUN mkdir -p /data
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn server.app:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1 --proxy-headers"]

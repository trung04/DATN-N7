FROM python:3.11-slim
WORKDIR /app
COPY ai/requirements-indexing.txt /app/requirements-indexing.txt
RUN pip install --no-cache-dir -r requirements-indexing.txt
COPY ai/app/indexing /app/app/indexing
COPY be/indexing /app/be/indexing
ENV PYTHONUNBUFFERED=1
ENTRYPOINT ["python", "-m", "app.indexing"]
CMD ["worker"]

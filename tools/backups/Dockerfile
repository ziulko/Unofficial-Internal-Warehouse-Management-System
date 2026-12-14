FROM docker:29-cli AS dockercli
FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends tzdata ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=dockercli /usr/local/bin/docker /usr/local/bin/docker
WORKDIR /app
COPY requirements.txt ./tools/backups/requirements.txt
RUN pip install --no-cache-dir -r tools/backups/requirements.txt
COPY *.py ./tools/backups/
ENV BACKUP_CONTROL_DIR=/control
CMD ["python", "tools/backups/agent.py"]

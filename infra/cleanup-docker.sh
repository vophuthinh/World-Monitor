#!/bin/sh
# Keeps disk use bounded on the deploy host: newest 3 rollback images and at most 5 GB of build cache.
# Install (weekly): 0 3 * * 0 /home/coe/worldmonitor/infra/cleanup-docker.sh >> /home/coe/worldmonitor-cleanup.log 2>&1
# The build cache is shared by the whole host; never add `docker image prune -a` here.
date
docker images worldmonitor --format '{{.CreatedAt}}|{{.Tag}}' | grep '|rollback-' | sort -r | tail -n +4 |
  cut -d'|' -f2 | xargs -r -I{} docker rmi "worldmonitor:{}"
docker builder prune -f --max-used-space 5GB | tail -n 1
df -h / | tail -n 1

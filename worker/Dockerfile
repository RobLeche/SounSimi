# Self-host the worker anywhere (Docker, a Hugging Face Space, Fly, Render...).
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libsndfile1 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir torch==2.6.0 --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir -r requirements.txt
ENV HF_HOME=/models
RUN python -c "from transformers import ClapModel, ClapProcessor as P; m='laion/larger_clap_music'; ClapModel.from_pretrained(m); P.from_pretrained(m)"
COPY soundsimilar_worker ./soundsimilar_worker
EXPOSE 7860
CMD ["uvicorn", "soundsimilar_worker.server:app", "--host", "0.0.0.0", "--port", "7860"]

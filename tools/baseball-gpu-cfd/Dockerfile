FROM pytorch/pytorch:2.7.1-cuda12.8-cudnn9-runtime

WORKDIR /app

RUN pip install --no-cache-dir numpy matplotlib warp-lang==1.20.1

COPY baseball_lbm_gpu.py fast_kernel.py bake_presets.py web_ui.py ui.html ./

ENV HOST=0.0.0.0
ENV PORT=8765
ENV NO_BROWSER=1
ENV PYTHONUNBUFFERED=1

EXPOSE 8765

CMD ["python", "web_ui.py"]

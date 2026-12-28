#!/usr/bin/env python3
"""
Compare speech-recognition models on the same recording.

  python compare_asr.py --video sermon1.mp4 --reference sermon1.txt \
      --models openai/whisper-small.en munasco/eko-stt-v1 EYEDOL/english-ASR --out results

--reference is a plain-text transcript written by a person (the "correct" text). It is optional:
without it the script only saves each model's transcript, so you can compare them by reading.
Needs: Python 3.9+, ffmpeg on the PATH, and  pip install transformers torch
(the first run downloads each model from Hugging Face; the large models need a GPU to be usable).
"""
import argparse, csv, os, re, subprocess, sys, time

def normalise(text):
    """lower case, no punctuation, single spaces: so only the words are compared"""
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9' ]+", " ", text.lower())).strip()

def word_errors(ref_words, hyp_words):
    """substitutions + deletions + insertions (Levenshtein distance on words)"""
    prev = list(range(len(hyp_words) + 1))
    for i, r in enumerate(ref_words, 1):
        cur = [i]
        for j, h in enumerate(hyp_words, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (r != h)))
        prev = cur
    return prev[-1]

def wer(reference, hypothesis):
    """word error rate, as a percentage of the reference words"""
    ref, hyp = normalise(reference).split(), normalise(hypothesis).split()
    if not ref:
        raise ValueError("the reference transcript is empty")
    return 100.0 * word_errors(ref, hyp) / len(ref)

def extract_audio(video, wav):
    """16 kHz mono WAV, the format the models expect"""
    subprocess.run(["ffmpeg", "-y", "-i", video, "-vn", "-ac", "1", "-ar", "16000", wav],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def transcribe(model_id, wav, device):
    from transformers import pipeline
    asr = pipeline("automatic-speech-recognition", model=model_id, device=device,
                   chunk_length_s=30, batch_size=4)
    t0 = time.time()
    out = asr(wav, return_timestamps=False)
    return out["text"].strip(), time.time() - t0

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--video", required=True)
    ap.add_argument("--reference", help="a plain-text transcript of what was said (optional)")
    ap.add_argument("--models", nargs="+", required=True, help="Hugging Face model ids")
    ap.add_argument("--out", default="results")
    ap.add_argument("--device", default=-1, type=int, help="-1 = CPU, 0 = first GPU")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    name = os.path.splitext(os.path.basename(args.video))[0]
    wav = os.path.join(args.out, name + ".wav")
    extract_audio(args.video, wav)
    ref = open(args.reference, encoding="utf-8").read() if args.reference else None
    rows = []
    for model_id in args.models:
        print(f"[{model_id}] transcribing…", flush=True)
        try:
            text, secs = transcribe(model_id, wav, args.device)
        except Exception as e:  # keep going with the other models
            print(f"  failed: {e}", file=sys.stderr)
            rows.append({"model": model_id, "wer_percent": "", "seconds": "", "note": str(e)[:200]})
            continue
        safe = model_id.replace("/", "_")
        with open(os.path.join(args.out, f"{name}__{safe}.txt"), "w", encoding="utf-8") as f:
            f.write(text)
        score = f"{wer(ref, text):.1f}" if ref else ""
        rows.append({"model": model_id, "wer_percent": score, "seconds": f"{secs:.0f}", "note": ""})
        print(f"  done in {secs:.0f} s" + (f", word error rate {score}%" if ref else ""), flush=True)
    with open(os.path.join(args.out, f"{name}__summary.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["model", "wer_percent", "seconds", "note"])
        w.writeheader(); w.writerows(rows)
    print(f"\nSummary saved to {os.path.join(args.out, name + '__summary.csv')}")

if __name__ == "__main__":
    main()

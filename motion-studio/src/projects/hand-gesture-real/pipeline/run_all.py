import os, runpy, sys
here = os.path.dirname(os.path.abspath(__file__))
runpy.run_path(os.path.join(here, "assemble.py"), run_name="__main__")
os.environ["LAB_IN_DIR"] = os.environ["LAB_OUT_DIR"]  # analyze the assembled scene clips
runpy.run_path(os.path.join(here, "analyze.py"), run_name="__main__")

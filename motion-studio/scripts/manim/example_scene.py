# Manim scene (no LaTeX needed: Text + Axes without numbers) — Thai-safe via Pango font
from manim import *
import os

FONT = os.environ.get("MANIM_FONT", "Leelawadee UI")
BG = "#F6E9CC"
NAVY = "#262F66"
TERRA = "#C65A32"


class ParabolaU(Scene):
    def construct(self):
        self.camera.background_color = BG
        title = Text("ทำไมกราฟ y = x² ถึงเป็นรูปตัว U", font=FONT, color=NAVY, weight=BOLD).scale(0.7).to_edge(UP)
        axes = Axes(
            x_range=[-3, 3, 1], y_range=[0, 9, 3], x_length=7, y_length=4.4,
            axis_config={"color": NAVY, "include_numbers": False, "include_tip": False},
        ).shift(DOWN * 0.6)
        graph = axes.plot(lambda x: x ** 2, x_range=[-3, 3], color=TERRA, stroke_width=7)
        dot = Dot(color=NAVY).move_to(axes.c2p(-3, 9))
        note = Text("ยกกำลังสอง = ติดลบก็กลายเป็นบวก", font=FONT, color=NAVY).scale(0.45).to_edge(DOWN)
        self.play(FadeIn(title, shift=DOWN * 0.3), Create(axes), run_time=1.2)
        self.play(Create(graph), MoveAlongPath(dot, graph), run_time=2.2, rate_func=smooth)
        self.play(Write(note), run_time=1.0)
        self.wait(0.8)
        # Audio-first: pad to the narration length so `motion-studio mix` lines up (TOTAL_SEC from timeline.json)
        total = float(os.environ.get("TOTAL_SEC", "0") or 0)
        if total > self.renderer.time:
            self.wait(total - self.renderer.time)

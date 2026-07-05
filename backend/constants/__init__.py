"""backend.constants — shared server-side constants package.

Exists so `from constants.mat_colors import MAT_COLORS` resolves
cleanly for callers already on the backend's flat sys.path (see
server.py imports which do `from ai_designer import router` etc.).
"""

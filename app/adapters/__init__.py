"""Data adapters: live RailRadar and Open-Meteo fog.

The live adapters (``railradar``, ``weather``) are isolated behind
``AdapterUnavailable`` / ``None`` so upstream failures degrade cleanly.
"""

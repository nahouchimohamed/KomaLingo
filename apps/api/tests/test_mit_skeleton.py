from app.mit import config, paths


def test_model_root_honours_env(tmp_path, monkeypatch):
    monkeypatch.setenv("MIT_MODEL_DIR", str(tmp_path / "w"))
    assert paths.model_root() == str(tmp_path / "w")
    assert (tmp_path / "w").is_dir()


def test_defaults_match_upstream():
    d = config.DetectorConfig()
    assert (d.detection_size, d.text_threshold, d.box_threshold, d.unclip_ratio) == (2048, 0.5, 0.7, 2.3)

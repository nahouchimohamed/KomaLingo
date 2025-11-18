from PIL import Image


def test_fixture_page_is_a_real_image(jp_page):
    with Image.open(jp_page) as im:
        assert im.size == (800, 1200)
        assert im.mode == "RGB"

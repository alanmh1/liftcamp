# Live body build: caucasian Squatch, white skin, MakeHuman CC0 face photos, Squatch tapered fade and no brows
U=/mnt/user-data/uploads/code/makehuman-assets
FADE=1 CAUCASIAN_M=1 SKIN_M=ffffff SKIN_F=ffffff FACE_DESAT=0.75 \
FACETEX=$U/skins/darthfurby_caucasian_female/darthfurby_caucasian_female.png \
FACETEX_M=$U/skins02_cc0/skins/toigo_light_skin_male_bronze/young_lightskinned_male_diffuse_Bronze.png \
python3 build_body.py "$@"
